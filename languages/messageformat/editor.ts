/** What the editor asks about a message: what a word means, what may stand at the cursor, and the library's layout. */
import { offsetAt, type Position } from "@paidia/protocol";
import type { CompletionItem, TextDocument } from "@paidia/worker";
import { parseMessage, stringifyMessage } from "messageformat";
import type { Tree } from "messageformat/cst";
import { languageName } from "./format.ts";
import { readingOf, type Span } from "./message.ts";
import { FORMS, FUNCTIONS } from "./words.ts";

/** Languages that show how far plural forms differ. */
const LANGUAGES = ["en", "fr", "cs", "pl", "lt", "ar", "cy"];

/** `**few** Polish: 2, 3, 4, 22; Arabic: 3, 4, 5, 6.` */
function form(name: string): string {
  const uses = LANGUAGES.flatMap((language) => {
    const rules = new Intl.PluralRules(language);
    const numbers = [...Array(100).keys()].filter((n) => rules.select(n) === name).slice(0, 4);
    return numbers.length > 0 ? [`${languageName(language)}: ${numbers.join(", ")}`] : [];
  });
  return `**${name}** A plural form. Some languages, with the first numbers that take it:\n\n${uses.join("; ")}.`;
}

/** Every part of the message that has a place, from the outermost to the innermost. */
function* nodes(value: unknown): Generator<Span & Record<string, unknown>> {
  if (typeof value !== "object" || value === null) return;
  if ("start" in value) yield value as Span & Record<string, unknown>;
  for (const inner of Object.values(value)) yield* nodes(inner);
}
const partsAt = (tree: Tree, at: number) =>
  [...nodes({ ...tree, errors: [] })].filter(({ start, end }) => start <= at && at < end);

const named = (node: Record<string, unknown> | undefined): string =>
  (node?.["name"] as { value: string }[] | undefined)?.map(({ value }) => value).join("") ?? "";

export function hover({ text }: TextDocument, position: Position): string | null {
  const around = partsAt(readingOf(text).tree, offsetAt(text, position));
  const key = around.find((node) => "keys" in node) && around.at(-1);
  if (key?.["type"] === "*") return "**\\*** Any value for which no other variant fits.";
  if (key?.["type"] === "literal" && FORMS.includes(String(key["value"])))
    return form(String(key["value"]));
  const ref = around.find((node) => node["type"] === "function");
  const name = named(ref);
  const about = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
  if (!about) return null;
  const option = named(around.find((node) => "equals" in node && node !== ref));
  const values = about.options[option];
  if (values) return `**${option}** An option of \`:${name}\`: ${values.join(", ")}.`;
  const options = Object.keys(about.options);
  return `**:${name}** ${about.what}${options.length > 0 ? `\n\nOptions: ${options.join(", ")}.` : ""}`;
}

/** What may stand at the end of the text before the cursor. */
function candidates(before: string, text: string): Omit<CompletionItem, "textEdit">[] {
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const inside = /\{[^{}]*$/.exec(before)?.[0];
  if (/\$[^\s{}=:]*$/.test(before))
    return [...readingOf(text).variables.keys(), ...declared(text)].map((label) => ({
      ...{ label, kind: 6 },
    }));
  if (inside === undefined) {
    if (/^\.\w*$/.test(line))
      return ["input", "local", "match"].map((label) => ({ label, kind: 14 }));
    if (/^\.match\s/m.test(before) && /^[\w\s*]*$/.test(line))
      return FORMS.map((label) => ({ label, kind: 20, detail: "a plural form" }));
    return [];
  }
  if (/(?:^\{|\s):\w*$/.test(inside))
    return Object.entries(FUNCTIONS).map(([label, { what }]) => ({ label, kind: 3, detail: what }));
  const [, name = "", option] = /:(\w+)\s(?:.*\s)?(?:(\w+)=)?[\w-]*$/s.exec(inside) ?? [];
  const options = Object.hasOwn(FUNCTIONS, name) ? (FUNCTIONS[name]?.options ?? {}) : {};
  if (option) return (options[option] ?? []).map((label) => ({ label, kind: 12 }));
  return Object.keys(options).map((label) => ({ label, kind: 10, detail: `of :${name}` }));
}
/** The names that the message declares itself. */
const declared = (text: string) =>
  [...text.matchAll(/^\.local\s+\$([^\s=]+)/gm)].map(([, name = ""]) => name);

export function completion({ text }: TextDocument, position: Position): CompletionItem[] {
  const before = text.slice(0, offsetAt(text, position));
  const word = /[\w-]*$/.exec(before)?.[0] ?? "";
  const start = { ...position, character: position.character - word.length };
  const seen = new Set<string>();
  return candidates(before, text)
    .filter(({ label }) => !seen.has(label) && seen.add(label))
    .map((item) => ({
      ...item,
      textEdit: { range: { start, end: position }, newText: item.label },
    }));
}

/** The message as the library writes it, or nothing where it has a mistake. */
export function layout({ text }: TextDocument): string | undefined {
  if (!readingOf(text).message) return undefined;
  const written = stringifyMessage(parseMessage(text));
  return text.endsWith("\n") && !written.endsWith("\n") ? `${written}\n` : written;
}
