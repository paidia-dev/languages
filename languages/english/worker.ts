/**
 * The worker of the English package: the language server and the outputs. The program is a text, and what
 * Harper finds in it is the result.
 */
import { type Item, offsetAt, positionAt, type Range } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve, type TextDocument } from "@paidia/worker";
import { Checks } from "../checks.ts";
import { code, count, MAX_ROWS, note, rowsOf } from "../show.ts";
import { type Check, corrected, type Finding, load } from "./harper.ts";

declare const __HARPER_VERSION__: string;

const rangeOf = (text: string, start: number, end: number): Range => ({
  start: positionAt(text, start),
  end: positionAt(text, end),
});

/** The dialect that the reader chose at Corrections. The other outputs and the editor take it too. */
const dialectOf = ({ settings }: TextDocument) => settings?.["corrections"]?.options?.["dialect"];

/** What is found in the reader's text; hidden text around it is not theirs. */
const findings = (check: Check, document: TextDocument, dialect = dialectOf(document)) =>
  check(document.text, dialect).filter(
    ({ start, end }) => document.codeStart <= start && end <= document.codeEnd,
  );

const diagnostics = (check: Check, document: TextDocument): Diagnostic[] =>
  findings(check, document).map(({ start, end, style, rule, message }) => ({
    range: rangeOf(document.text, start, end),
    severity: style ? 3 : 2,
    source: "harper",
    code: rule,
    message,
  }));

const quoted = (text: string) => `“${text.replaceAll("\n", "↵")}”`;
const toWrite = (words: string) => (words ? quoted(words) : "nothing");

function table({ text: whole }: TextDocument, found: Finding[]): Item {
  return {
    kind: "application/vnd.playground.table+json",
    data: {
      columns: ["Text", "Write", "Why"],
      rows: found.map(({ text, instead, message }) => [
        quoted(text),
        instead.map(toWrite).join(" or "),
        message,
      ]),
      ranges: found.map(({ start, end }) => rangeOf(whole, start, end)),
    },
  };
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}’']+/gu) ?? [];
/** How much of the author's text must still be in the reader's. */
const ENOUGH = 0.75;

/** An exercise: the tests are the text as its author would have it. */
function verdicts(check: Check, ctx: ProduceContext) {
  const { document, tests } = ctx;
  if (tests === undefined) return "ok";
  const checks = new Checks(ctx);
  if (words(tests).length === 0) return checks.close("the author's text");
  // What is found in the author's own text is no mistake here.
  const own = check(tests, dialectOf(document)).map(({ rule, text }) => `${rule} ${text}`);
  const left = findings(check, document).filter((f) => !own.includes(`${f.rule} ${f.text}`));
  const text = "The text is still there";
  checks.begin(text);
  const rest = words(document.text.slice(document.codeStart, document.codeEnd));
  const there = words(tests).filter((word) => {
    const at = rest.indexOf(word);
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  }).length;
  const all = words(tests).length;
  checks.add(
    there >= all * ENOUGH
      ? { name: text, ok: true }
      : { name: text, ok: false, message: `${there} of its ${count(all, "word")} are there.` },
  );
  const none = "Nothing is left to correct";
  checks.begin(none);
  const which = left.map((f) => quoted(f.text)).join(", ");
  checks.add({ name: none, ok: left.length === 0, ...(which ? { message: which } : {}) });
  return checks.close("the author's text");
}

serve(
  load().then((check) => ({
    name: "english",
    version: __HARPER_VERSION__,
    capabilities: { codeActionProvider: { codeActionKinds: ["quickfix"] } },
    diagnose: (document) => diagnostics(check, document),
    hover: (document, position) => {
      const at = offsetAt(document.text, position);
      const found = findings(check, document).find(({ start, end }) => start <= at && at < end);
      return found ? `**${found.kind}.** ${found.about}` : null;
    },
    requests: {
      "textDocument/codeAction": ({ range }, _signal, document) => {
        if (!document) return null;
        const whole = document.text;
        const [from, to] = [offsetAt(whole, range.start), offsetAt(whole, range.end)];
        const found = findings(check, document);
        const here = found.filter(({ start, end }) => start <= to && from <= end);
        const write = (title: string, places: { to: [number, number]; words: string }[]) => {
          const edits = places.map((p) => ({ range: rangeOf(whole, ...p.to), newText: p.words }));
          return { title, kind: "quickfix", edit: { changes: { [document.uri]: edits } } };
        };
        const all = here.length > 0 ? corrected(whole, found).changes : [];
        return [
          ...here.flatMap(({ start, end, text, instead }) =>
            instead.map((words) =>
              write(words ? `Write ${quoted(words)}` : `Remove ${quoted(text)}`, [
                { to: [start, end], words },
              ]),
            ),
          ),
          ...(all.length > 1 ? [write("Take the first suggestion everywhere", all)] : []),
        ];
      },
    },
    produce: {
      corrections: (ctx) => {
        const found = findings(check, ctx.document, ctx.options["dialect"]);
        const { codeStart, codeEnd, text } = ctx.document;
        const size = count(words(text.slice(codeStart, codeEnd)).length, "word");
        if (found.length === 0)
          return { status: "ok", items: [note(`Harper finds nothing to correct in ${size}.`)] };
        // A text in another language has a finding for each word.
        const shown = found.slice(0, MAX_ROWS);
        const rest = rowsOf(shown.length, found.length, false).map((said) => note(said));
        return { status: "ok", items: [table(ctx.document, shown), ...rest] };
      },
      corrected: (ctx) => {
        const { codeStart, codeEnd, text } = ctx.document;
        const mine = text.slice(codeStart, codeEnd);
        const found = findings(check, ctx.document);
        const result = corrected(
          mine,
          found.map((f) => ({ ...f, start: f.start - codeStart, end: f.end - codeStart })),
        );
        const mappings = result.changes.map(({ from, to: [start, end] }) => ({
          from: rangeOf(result.text, ...from),
          to: rangeOf(text, start + codeStart, end + codeStart),
        }));
        const item = code("english", result.text);
        return { status: "ok", items: [{ ...item, data: { ...(item.data as object), mappings } }] };
      },
      check: (ctx) => verdicts(check, ctx),
    },
  })),
);
