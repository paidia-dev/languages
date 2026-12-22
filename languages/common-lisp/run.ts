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
import { formAt, offsetOf, type Part, placed, plain } from "./places.ts";
import type { End } from "./program.ts";
import { listAt, read } from "./reader.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** A text as a string that Common Lisp reads. */
const lisp = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
});

/** What ended a program, in words; none if it came to its end. */
function said({ failure, ending, deepest }: End): { message: string; type?: string } | undefined {
  if (failure) {
    const { message, type } = failure;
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
  if ("deep" in ending)
    return {
      message: `The calls are nested too deeply: the browser's stack holds no more than ${ending.deep} here${
        deepest ? `, the last of ${deepest}` : ""
      }`,
    };
  return { message: `ECL itself failed: ${ending.crash}` };
}

/** How an error's text and marks look in the document, for a program that failed. */
function report(end: End, parts: Part[], text: string): Item[] {
  const words = said(end);
  if (!words) return [];
  const part = parts.find((p) => p.name === end.part) ?? parts.at(-1);
  if (!part) return [stderr(`${words.message}\n`)];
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
  const items = [
    stderr(`${[`${placed(part, offset)}: ${type}${message}`, ...calls].join("\n")}\n`),
  ];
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
      const before = [
        ...parts.slice(0, -1).flatMap((p) => sources(p.text)),
        ...sources(text, top.start),
      ];
      const items: Item[] = [];
      const end = await execute(
        call,
        `(:definitions (${before.map(lisp).join(" ")}) :form ${lisp(text.slice(form.start, form.end))})`,
        (some) => items.push(...some),
        signal,
      );
      const words = said(end);
      if (words) return { status: "error", items: [stderr(`${words.message}\n`)] };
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
        const { document, stdin, argv, emit, signal } = given;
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
          `(:parts (${request.join(" ")}) :input ${lisp(stdin ?? "")} :arguments (${(argv ?? []).map(lisp).join(" ")}))`,
          emit,
          signal,
        );
        const items = report(end, parts, document.text);
        if (items.length > 0) return { status: "error", items };
        if (end.ending && "exit" in end.ending && end.ending.exit !== 0)
          return {
            status: "error",
            items: [stderr(`The program ended itself with code ${end.ending.exit}\n`)],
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

/** The forms of a text, up to an offset, each as text. */
const sources = (text: string, to = text.length): string[] =>
  read(text)
    .forms.filter((f) => f.end <= to && !(f.type === "list" && !f.closed))
    .map((f) => text.slice(f.start, f.end));

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then(start),
);
