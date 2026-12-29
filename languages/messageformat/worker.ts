/**
 * The worker of the package `messageformat`: the language server and the outputs, on the library `messageformat`.
 * It reads, checks, formats and lays out; what stands here asks it for more than one message at once, and says what
 * comes back in words.
 */
import { type Item, positionAt } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Checks } from "../checks.ts";
import { grouped, note } from "../show.ts";
import { completion, hover, layout } from "./editor.ts";
import {
  type Form,
  type Formatted,
  formatted,
  formsOf,
  type Given,
  givenBy,
  languageName,
  MOST,
  plain,
  type Values,
  valuesFor,
} from "./format.ts";
import { isRead, type Read, readingOf, spanOf } from "./message.ts";

declare const __VERSION__: string;

const listed = (values: Values) =>
  Object.entries(values)
    .map(([name, value]) => `${name} = ${value}`)
    .join(", ");
/** `one`, `* few`. */
const keysOf = ({ variant }: Formatted) =>
  variant?.keys.map((key) => (key.type === "*" ? "*" : key.value)).join(" ") ?? "";

/** What went wrong while a message was formatted, once each. */
const troubles = ({ errors }: Formatted): string[] => [
  ...new Set(
    errors.map(({ type, message, source }) =>
      type === "unresolved-variable"
        ? `${source} has no value here, so its name stands in the text.`
        : message,
    ),
  ),
];

interface Produced {
  status: "ok" | "error";
  items: Item[];
}
/** One output: what `make` gives for a message without a mistake, and the mistakes of any other. */
const output =
  (make: (reading: Read, given: Given, ctx: ProduceContext) => Item[] | Produced) =>
  (ctx: ProduceContext): Produced => {
    const reading = readingOf(ctx.document.text);
    const given = givenBy(ctx.argv ?? []);
    if (!isRead(reading)) {
      const kind = "application/vnd.playground.diagnostics+json";
      return { status: "error", items: [{ kind, data: reading.faults }] };
    }
    if (given.not) return { status: "error", items: [note(given.not)] };
    const made = make(reading, given, ctx);
    return Array.isArray(made) ? { status: "ok", items: made } : made;
  };

const message = output((reading, { languages: [language = "en"], values }, { args }) => {
  const { number = 1 } = (args ?? {}) as { number?: number };
  const all = valuesFor(reading, values, number);
  const result = formatted(reading.message, language, all);
  const range = ({ start, end }: { start: number; end: number }) => ({
    start: positionAt(result.text, start),
    end: positionAt(result.text, end),
  });
  const variant = result.variant && spanOf(result.variant);
  const whole = variant ? [{ from: { start: 0, end: result.text.length }, to: variant }] : [];
  const mappings = [...whole, ...result.parts].map(({ from, to }) => ({
    from: range(from),
    to: reading.range(to),
  }));
  const used = Object.fromEntries(
    Object.entries(all).filter(([name]) => reading.variables.has(name)),
  );
  const how = [`In ${languageName(language)}`, ...(listed(used) ? [`with ${listed(used)}`] : [])];
  const taken = result.variant ? `: the variant ${keysOf(result)}` : "";
  return [
    {
      kind: "application/vnd.playground.code+json",
      data: { language: "text", text: result.text.replace(/\n$/, ""), mappings },
    },
    note([`${how.join(", ")}${taken}.`, ...troubles(result)].join("\n")),
  ];
});

/** `2, 3, 4, 22, …`, or for several variables `count = 1, guests = 2`. */
function examples({ examples }: Form): string {
  const [first = {}] = examples;
  if (Object.keys(first).length !== 1) return listed(first);
  const some = examples.slice(0, 4).map((values) => Object.values(values)[0]);
  return [...some, ...(examples.length > 4 ? ["…"] : [])].join(", ");
}

const forms = output((reading, { languages, values }) => {
  const found = (languages.length > 0 ? languages : ["en", "pl", "ar"]).map((language) =>
    formsOf(reading, language, values),
  );
  const all = found.flatMap(({ forms }) => forms);
  const select = reading.message.type === "select";
  const table = {
    columns: ["Language", ...(select ? ["Values", "Message", "Form", "Variant"] : ["Message"])],
    rows: all.map((form) => {
      const [language, text] = [languageName(form.language), form.result.text.trim()];
      // A number that no plural form is asked for, as with `select=exact`, has none.
      const names = form.names.join(", ").replaceAll("*", "–");
      return select
        ? [language, examples(form), text, names, keysOf(form.result)]
        : [language, text];
    }),
    ranges: all.map(({ result: { variant } }) => {
      const span = variant && spanOf(variant);
      return span ? reading.range(span) : null;
    }),
  };
  const said = [...new Set(all.flatMap(({ result }) => troubles(result)))];
  if (found.some(({ more }) => more))
    said.push(
      `The variables have more combinations of values than the first ${grouped(MOST)}, which are tried here.`,
    );
  return [
    { kind: "application/vnd.playground.table+json", data: table },
    ...(said.length > 0 ? [note(said.join("\n"))] : []),
  ];
});

/** A line `pl count=2 => Masz 2 pliki.` for each test. A line that starts with `#` says something about them. */
const check = output((reading, _given, ctx) => {
  if (ctx.tests === undefined) return [];
  const checks = new Checks(ctx);
  for (const line of ctx.tests.split(/\r?\n/)) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const [given = "", ...rest] = line.split("=>");
    const name = given.trim();
    checks.begin(name);
    const words = (name.match(/(?:"[^"]*"|\S)+/g) ?? []).map((word) => word.replaceAll('"', ""));
    const { languages, values, not } = givenBy(words);
    if (rest.length === 0 || not) {
      const form = "A test is a line such as `pl count=2 => Masz 2 pliki.`";
      checks.add({ name, ok: false, message: not ?? form });
      continue;
    }
    const expected = plain(rest.join("=>"));
    const results = (languages.length > 0 ? languages : ["en"]).map((language) =>
      formatted(reading.message, language, values),
    );
    const wrong = results.find((result) => plain(result.text) !== expected);
    checks.add({
      ...{ name, ok: !wrong },
      ...(wrong ? { expected, got: plain(wrong.text) } : {}),
    });
  }
  return { status: checks.close("tests"), items: [] };
});

serve({
  name: "messageformat",
  version: __VERSION__,
  capabilities: { documentFormattingProvider: true },
  diagnose: ({ text }) => readingOf(text).faults,
  ...{ hover, completion },
  requests: {
    "textDocument/formatting": (_params, _signal, document) => {
      const { text, codeStart, codeEnd } = document;
      // Hidden text around the reader's is not theirs to lay out.
      const written = codeStart === 0 && codeEnd === text.length ? layout(document) : undefined;
      if (written === undefined || written === text) return [];
      const end = positionAt(text, text.length);
      return [{ range: { start: { line: 0, character: 0 }, end }, newText: written }];
    },
  },
  sideBySide: ["message", "forms"],
  produce: { message, forms, check },
});
