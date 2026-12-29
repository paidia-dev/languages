/** Messages formatted by the library, for the languages and the values that a page or a test names. */
import { MessageFormat, type Model } from "messageformat";
import { DraftFunctions } from "messageformat/functions";
import { origin, type Read, type Reading, type Span, spanOf } from "./message.ts";
import { FORMS } from "./words.ts";

export type Values = Record<string, string | number>;

/** What `pl count=2 name="Ada Lovelace"` says: languages, and values by their names. */
export interface Given {
  languages: string[];
  values: Values;
  /** Why a language cannot be taken, as a sentence. */
  not?: string;
}

export function givenBy(words: string[]): Given {
  const given: Given = { languages: [], values: {} };
  for (const word of words) {
    const at = word.indexOf("=");
    if (at > 0) given.values[word.slice(0, at).replace(/^\$/, "")] = word.slice(at + 1);
    else {
      let known: string[] = [];
      try {
        known = Intl.PluralRules.supportedLocalesOf(word);
      } catch {
        given.not ??= `“${word}” names no language. Write it as in en, pt-BR or zh-Hant, and a value as in name=Ada.`;
        continue;
      }
      if (known.length === 0)
        given.not ??= `This browser knows no plural forms for the language “${word}”.`;
      given.languages.push(word);
    }
  }
  return given;
}

/** `Polish`. */
export const languageName = (tag: string): string =>
  new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;

/** A point in time for what a page gives no value: the same everywhere, as it names no time zone. */
const MOMENT = "2027-03-14T09:05:00";

/** The values of a message's variables: those given, and else `number` or a sample date. A text has none. */
export function valuesFor({ variables }: Reading, given: Values, number: number): Values {
  const values: Values = { ...given };
  for (const [name, kind] of variables)
    if (kind === "number") values[name] ??= number;
    else if (kind === "date") values[name] ??= MOMENT;
  return values;
}

type Pattern = Model.Pattern;
/** A message formatted, with where each placeholder's part of it comes from. */
export interface Formatted {
  text: string;
  /** Of a message with `.match`, the variant that was taken. */
  variant?: Model.Variant;
  parts: { from: Span; to: Span }[];
  /** What could not be formatted. */
  errors: { type: string; message: string; source: string }[];
}

// Without the marks for the direction around each value: a playground shows an invisible character as a box.
const formatter = (language: string, message: Model.Message) =>
  new MessageFormat(language, message, { functions: DraftFunctions, bidiIsolation: "none" });
const quiet = () => {};
/** The invisible characters that say which way a text runs. */
const MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/g;

/** The variant that the library takes: it formats the message with each text replaced by its number. */
function variantOf(message: Model.SelectMessage, language: string, values: Values) {
  const variants = message.variants.map(({ keys }, at) => ({ keys, value: [String(at)] }));
  const taken = formatter(language, { ...message, variants }).format(values, quiet);
  return message.variants[Number(taken)];
}

/** Which of `keys` the library takes for a selector's value, with the plural forms after them. */
function keyOf(
  message: Model.SelectMessage,
  at: number,
  keys: string[],
  language: string,
  values: Values,
) {
  const selector = message.selectors[at] as Model.VariableRef;
  const variants = [...new Set([...keys, ...FORMS, "*"])].map((value) => ({
    keys: [value === "*" ? { type: "*" as const } : { type: "literal" as const, value }],
    value: [value],
  }));
  const asked = { ...message, selectors: [selector], variants };
  return formatter(language, asked).format(values, quiet);
}

export function formatted(message: Model.Message, language: string, values: Values): Formatted {
  const errors: Formatted["errors"] = [];
  const parts = formatter(language, message).formatToParts(values, (error) => errors.push(error));
  const variant = message.type === "select" ? variantOf(message, language, values) : undefined;
  const pattern: Pattern = message.type === "select" ? (variant?.value ?? []) : message.pattern;
  const result: Formatted = { text: "", parts: [], errors, ...(variant ? { variant } : {}) };
  // The parts come in the order of the pattern.
  const elements = pattern[Symbol.iterator]();
  for (const part of parts) {
    const from = result.text.length;
    const element = elements.next().value;
    if (part.type === "markup") continue;
    const written =
      part.parts?.map(({ value }) => value).join("") ?? part.value ?? `{${part.source}}`;
    // `Intl` has marks of its own in some languages.
    result.text += typeof element === "string" ? written : written.replace(MARKS, "");
    const to = typeof element === "object" ? spanOf(element) : undefined;
    if (to) result.parts.push({ from: { start: from, end: result.text.length }, to });
  }
  return result;
}

/** A text as a test compares it: without the marks for the direction, and any space as a plain one. */
export const plain = (text: string): string => text.replace(MARKS, "").replace(/\s+/g, " ").trim();

const SAMPLES = [...Array(13).keys(), 20, 21, 22, 100, 101, 1_000_000, 1.5];
/** As many combinations of values are tried for a language. */
export const MOST = 2000;

/** A form of the message in a language: the values that lead to it, and what comes of the first. */
export interface Form {
  language: string;
  /** For each variable of `.match` its plural form, or its key. */
  names: string[];
  examples: Values[];
  result: Formatted;
}

/**
 * Every form that a message takes in a language, by the variant and the plural forms of its numbers. `more`:
 * there are more combinations of values than are tried.
 */
export function formsOf(
  reading: Read,
  language: string,
  given: Values,
): { forms: Form[]; more: boolean } {
  const { message, variables } = reading;
  if (message.type !== "select") {
    const result = formatted(message, language, valuesFor(reading, given, 1));
    return { forms: [{ language, names: [], examples: [], result }], more: false };
  }
  const origins = message.selectors.map(({ name }) => origin(message, name));
  const tried = [...new Set(origins)].filter((name) => name !== undefined);
  const keysAt = (at: number) =>
    message.variants.flatMap(({ keys: { [at]: key } }) =>
      key && key.type !== "*" ? [key.value] : [],
    );
  const samples = tried.map((name) => {
    const selectors = [...origins.keys()].filter((at) => origins[at] === name);
    const keys = selectors.flatMap(keysAt);
    if (variables.get(name) !== "number") return [...new Set([...keys, "…"])];
    const numbers = keys.map(Number).filter((n) => Number.isFinite(n));
    // The fractions last: most messages count whole things.
    const fraction = (n: number) => Number(!Number.isInteger(n));
    const all = [...new Set([...SAMPLES, ...numbers])].toSorted(
      (a, b) => fraction(a) - fraction(b) || a - b,
    );
    if (tried.length === 1) return all;
    // Several variables: of each the first number for a form or a key.
    const seen = new Set<string>();
    return all.filter((number) => {
      const values = valuesFor(reading, { ...given, [name]: number }, 1);
      const taken = selectors.map((at) => keyOf(message, at, keysAt(at), language, values)).join();
      return !seen.has(taken) && seen.add(taken);
    });
  });
  const count = samples.reduce((product, { length }) => product * length, 1);
  let combinations: Values[] = [{}];
  for (const [at, name] of tried.entries())
    combinations = combinations
      .slice(0, MOST)
      .flatMap((values) => (samples[at] ?? []).map((value) => ({ ...values, [name]: value })));

  const forms = new Map<string, Form>();
  for (const values of combinations.slice(0, MOST)) {
    const all = valuesFor(reading, { ...given, ...values }, 1);
    const names = origins.map((name, at) =>
      name && variables.get(name) !== "number"
        ? String(values[name])
        : keyOf(message, at, [], language, all),
    );
    const key = `${message.variants.indexOf(variantOf(message, language, all) as Model.Variant)} ${names}`;
    const form = forms.get(key);
    if (form) form.examples.push(values);
    else
      forms.set(key, {
        language,
        names,
        examples: [values],
        result: formatted(message, language, all),
      });
  }
  return { forms: [...forms.values()], more: count > MOST };
}
