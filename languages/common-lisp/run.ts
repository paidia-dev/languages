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
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Lines } from "../scheme/reader.ts";
import { loadExecute } from "./execute.ts";
import { definitions } from "./names.ts";
import { charactersBefore, formAt, offsetOf, type Part, placed, plain } from "./places.ts";
import type { End } from "./program.ts";
import { listAt, read, type Span } from "./reader.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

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
function report(end: End, parts: Part[], text: string): Item[] {
  const words = said(end);
  if (!words) return [];
  const part = parts.find((p) => p.name === end.part) ?? parts.at(-1);
  if (!part) return [ended(`${words.message}\n`)];
  const { failure } = end;
  let offset = offsetOf(part.text, end.form ?? 0);
  let { message } = words;
  if (failure?.at !== undefined) {
    const at = offsetOf(part.text, failure.at);
    if (failure.type === "END-OF-FILE") {
      // Where it is not closed says more than where the text ends.
      const open = read(part.text).errors.findLast((e) => e.start >= offset);
      if (open) offset = open.start;
      message = open?.message ?? "The program ends inside this form";
    } else offset = Math.max(offset, at - 1);
  }

  const own = new Map(
    parts.flatMap((p) =>
      definitions(p.text)
        .reverse()
        .map((d) => [d.name, placed(p, d.atom.start)] as const),
    ),
  );
  const calls = (failure?.calls ?? []).flatMap(({ name, standard }) => {
    const place = own.get(name);
    if (place) return `  in ${name} (${place})`;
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
  const items = [ended(`${[`${placed(part, offset)}: ${type}${message}`, ...calls].join("\n")}\n`)];
  if (part.document && !placed(part, offset).startsWith("setup"))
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

async function start({ outputs }: { outputs: OutputDecl[] }): Promise<void> {
  const execute = await loadExecute();

  const partsOf = ({ context, document, firstLine }: ProduceContext): Part[] => [
    ...context
      .filter((c) => c.role === "prelude" || c.role === "setup")
      .map(({ text }, i) => ({ name: `setup ${i}`, text, hidden: 0, document: false })),
    { name: "main.lisp", text: document.text, hidden: firstLine, document: true },
  ];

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
      const parts = partsOf(given);
      const main = parts.at(-1) as Part;
      const before = [
        ...parts.slice(0, -1).flatMap((p) => sources(p)),
        ...sources(main, top.start),
      ];
      const [start = 0] = charactersBefore(text, [form.start]);
      const items: Item[] = [];
      const end = await execute(
        call,
        `(:definitions (${before.join(" ")}) :form ${place(main, start, form)})`,
        (some) => items.push(...some),
        signal,
      );
      const failed = report(end, parts, text).filter((i) => i.kind !== DIAGNOSTICS);
      if (failed.length > 0) {
        const itself = end.part === main.name && end.form === start;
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

  serve({
    name: "common-lisp",
    outputs,
    reset() {},
    produce: {
      async run(given) {
        const { document, stdin, argv, emit, input, signal } = given;
        const parts = partsOf(given);
        const request = parts.map((part) => {
          // The values of what the reader does not see are not shown.
          const shown = part.document
            ? [...part.text.split("\n").slice(0, part.hidden).join("\n")].length
            : "nil";
          return `(${lisp(part.name)} ${lisp(part.text)} ${shown})`;
        });
        const end = await execute(
          "run",
          // The page's text goes in whole; without one each line that the program reads is asked for.
          `(:parts (${request.join(" ")}) :input ${stdin ? lisp(stdin) : "nil"} :arguments (${(argv ?? []).map(lisp).join(" ")}))`,
          emit,
          signal,
          input,
        );
        const items = report(end, parts, document.text);
        if (items.length > 0) return { status: "error", items };
        if (end.ending && "exit" in end.ending && end.ending.exit !== 0)
          return {
            status: "error",
            items: [ended(`The program ended itself with code ${end.ending.exit}\n`)],
          };
        return "ok";
      },
      expand: atCursor("expand"),
      bytecode: atCursor("bytecode"),
    },
  });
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

/** A form for the driver: the name of its part, where in that it begins, in characters, its text. */
const place = (part: Part, start: number, form: Span) =>
  `(${lisp(part.name)} ${start} ${lisp(part.text.slice(form.start, form.end))})`;

/** The forms of a part, up to an offset. */
function sources(part: Part, to = part.text.length): string[] {
  const forms = read(part.text).forms.filter(
    (f) => f.end <= to && !(f.type === "list" && !f.closed),
  );
  const starts = charactersBefore(
    part.text,
    forms.map((f) => f.start),
  );
  return forms.map((form) => place(part, starts.next().value as number, form));
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then(start),
);
