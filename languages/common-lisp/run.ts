/**
 * The run worker of the Common Lisp package. Each program runs in a worker of its own, with an ECL
 * that no other program has used (./execute.ts).
 *
 *   run       evaluates the program form by form, as `load` does. What it prints comes as
 *             `text/x-ansi`; the values of a form that say something, one a line, as `text/plain`
 *             (`evaluate` in driver.lisp says which). An error that nothing handles ends the run,
 *             with its place, its type and the functions it came through, and marks its form.
 *   expand    the form at the cursor with its macro expanded, and expanded until it is none.
 *   bytecode  what ECL's compiler makes of the function or the form at the cursor.
 *
 * The last two evaluate the definitions before that form first, and nothing else.
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server, type TextDocument } from "@paidia/worker";
import { endedWith } from "../ended.ts";
import { Lines } from "../scheme/reader.ts";
import { loadExecute } from "./execute.ts";
import { definitions } from "./names.ts";
import { charactersBefore, formAt, MAIN, offsetOf, placed, plain } from "./places.ts";
import type { End } from "./program.ts";
import { listAt, read, type Span } from "./reader.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** A text as a string that Common Lisp reads. */
const lisp = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

/** What the worker says of how a run ended. The `id` keeps it apart from what the program printed. */
const ended = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

/**
 * A full stack, in words. Fewer than 200 calls (`here`, of the browser's stack that was full) fill
 * none: then it was what the innermost function of the engine was at, the compiler or another.
 */
function full(calls: number, here: number, last: string | undefined, macro: string | undefined) {
  if (here >= 200)
    return `The calls are nested too deeply: the stack holds no more than ${calls} here${
      last ? `, the last of ${last}` : ""
    }`;
  if (macro)
    return `The macro ${macro} expands without end, or too deeply: what it expands to uses it again`;
  if (macro === "")
    return "This code is nested too deeply to be compiled, or a macro in it expands without end";
  return "This data is nested too deeply for the stack, or it holds itself";
}

/** What ended a program, in words; none if it came to its end. */
function said(end: End): { message: string; type?: string } | undefined {
  const { failure, ending, deepest, macro } = end;
  if (failure) {
    const { message, type, deep, calls } = failure;
    if (deep !== undefined)
      return { message: full(deep, deep, calls.find((call) => !call.standard)?.name, macro) };
    if (type === "STORAGE-EXHAUSTED")
      return { message: "The program's data filled the memory it can have, 512 MB", type };
    if (type === "SIMPLE-CONDITION")
      return {
        message: `${message}\n(There is no debugger here, so the run ends.)`,
        type: "BREAK",
      };
    return { message: plain(message), ...(type ? { type } : {}) };
  }
  if (!ending || "exit" in ending) return undefined;
  if ("deep" in ending) return { message: full(ending.deep, ending.here, deepest, macro) };
  if (ending.crash === "out of memory")
    return { message: "The browser has no memory left for this program" };
  return { message: `ECL itself failed: ${ending.crash}` };
}

/** How an error's text and marks look in the document, for a program that failed. */
function report(end: End, { text, firstLine, codeStart }: TextDocument): Item[] {
  const words = said(end);
  if (!words) return [];
  const { failure } = end;
  let offset = offsetOf(text, end.form ?? 0);
  let { message } = words;
  if (failure?.at !== undefined) {
    const at = offsetOf(text, failure.at);
    if (failure.type === "END-OF-FILE") {
      // Where it is not closed says more than where the text ends.
      const open = read(text).errors.findLast((e) => e.start >= offset);
      if (open) offset = open.start;
      message = open?.message ?? "The program ends inside this form";
    } else offset = Math.max(offset, at - 1);
  }

  const place = (at: number) => placed(text, firstLine, at);
  const own = new Map(
    definitions(text)
      .reverse()
      .map((d) => [d.name, place(d.atom.start)] as const),
  );
  const calls = (failure?.calls ?? []).flatMap(({ name, standard }) => {
    const defined = own.get(name);
    if (defined) return `  in ${name} (${defined})`;
    // Of Common Lisp's own functions only those that the program has methods of.
    return standard ? [] : `  in ${name}`;
  });
  // Of many calls the ends say most.
  if (calls.length > 12) calls.splice(8, calls.length - 11, "  …");
  const type =
    words.type &&
    words.type !== "SIMPLE-ERROR" &&
    failure?.at === undefined &&
    !message.startsWith(words.type)
      ? `${words.type}: `
      : "";
  const items = [ended(`${[`${place(offset)}: ${type}${message}`, ...calls].join("\n")}\n`)];
  if (offset >= codeStart)
    items.push({
      kind: DIAGNOSTICS,
      data: [
        {
          range: new Lines(text).range(formAt(text, offset)),
          severity: 1,
          source: "common-lisp",
          message,
        },
      ],
    });
  return items;
}

async function start(): Promise<Server> {
  const execute = await loadExecute();

  /** The definitions before the form at the cursor, and that form. */
  const atCursor =
    (call: "expand" | "bytecode") =>
    async (given: ProduceContext): Promise<{ status: "ok" | "error"; items: Item[] }> => {
      const { document, range, signal } = given;
      const { text } = document;
      const lines = new Lines(text);
      const offset = range ? lines.offset(range.start) : 0;
      const { forms } = read(text);
      const top = forms.find((f) => f.start <= offset && offset <= f.end);
      const form = call === "expand" ? top && listAt(top, offset) : top;
      if (!top || !form)
        return {
          status: "ok",
          items: [{ kind: "text/plain", data: "Put the cursor in a form." }],
        };
      const [start = 0] = charactersBefore(text, [form.start]);
      const items: Item[] = [];
      const end = await execute(
        call,
        `(:definitions (${sources(text, top.start).join(" ")}) :form ${source(text, start, form)})`,
        // Only the code is shown, not what the definitions print.
        { emit: (some) => items.push(...some) > 0, print: () => true },
        signal,
      );
      const failed = report(end, document).filter((i) => i.kind !== DIAGNOSTICS);
      if (failed.length > 0) {
        const itself = end.form === start;
        const why = "This form needs those before it, and one of them fails:\n";
        return {
          status: "error",
          items: itself ? failed : [{ ...ended(why), id: "before" }, ...failed],
        };
      }
      const codes = items.filter((i) => i.kind === "application/vnd.playground.code+json");
      if (codes.length === 0)
        return {
          status: "ok",
          items: [{ kind: "text/plain", data: "This form is no use of a macro." }],
        };
      const to = lines.range(form);
      return {
        status: "ok",
        items: codes.map((item) => {
          const { text } = item.data as { text: string };
          const code = call === "expand" ? text : listing(text);
          return {
            kind: "application/vnd.playground.code+json",
            data: {
              language: call === "expand" ? "common-lisp" : "text",
              text: code,
              mappings: [{ from: new Lines(code).range({ start: 0, end: code.length }), to }],
            },
          };
        }),
      };
    };

  return {
    name: "common-lisp",
    reset() {},
    sideBySide: ["run", "expand", "bytecode"],
    produce: {
      async run(given) {
        const { document, stdin, argv, emit, print, input, signal } = given;
        const { text, codeStart } = document;
        // The values of what the reader does not see are not shown.
        const shown = [...text.slice(0, codeStart)].length;
        const end = await execute(
          "run",
          // The page's text goes in whole; without one each line that the program reads is asked for.
          `(:parts ((${lisp(MAIN)} ${lisp(text)} ${shown})) :input ${stdin ? lisp(stdin) : "nil"} :arguments (${(argv ?? []).map(lisp).join(" ")}))`,
          { emit, print },
          signal,
          input,
        );
        const items = report(end, document);
        if (items.length > 0) return { status: "error", items };
        if (end.ending && "exit" in end.ending && end.ending.exit !== 0)
          return {
            status: "error",
            items: [ended(`${endedWith(end.ending.exit)}\n`)],
          };
        return "ok";
      },
      expand: atCursor("expand"),
      bytecode: atCursor("bytecode"),
    },
  };
}

/** ECL's listing of a function without the constants it begins with, its columns with spaces. */
const listing = (text: string) =>
  text
    .slice(text.indexOf("Name:"))
    .split("\n")
    .map((line) =>
      line.replace(/([^\t]*)\t/g, (_, before: string) => `${before.padEnd(7)} `).trimEnd(),
    )
    .join("\n");

/** A form for the driver: where in the text it begins, in characters, and what it is. */
const source = (text: string, start: number, form: Span) =>
  `(${lisp(MAIN)} ${start} ${lisp(text.slice(form.start, form.end))})`;

/** The forms of a text that end before an offset. */
function sources(text: string, to: number): string[] {
  const forms = read(text).forms.filter((f) => f.end <= to && !(f.type === "list" && !f.closed));
  const starts = charactersBefore(
    text,
    forms.map((f) => f.start),
  );
  return forms.map((form) => source(text, starts.next().value as number, form));
}

serve(start());
