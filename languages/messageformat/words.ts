/** What the package says of its own: the mistakes in words, and what each function and option does. */

/** A mistake of the library's, by its type; `at` is the text from its place on. */
export function mistake(type: string, message: string, at: string): string {
  // The library writes a space with quotes or without.
  const missing = /^Missing (.*) at /s.exec(message)?.[1]?.replace("' '", " ");
  if (type === "missing-syntax") {
    if (missing === "{" && at.startsWith("."))
      return "A message that starts with a dot starts with `.input`, `.local` or `.match`. For a text with a dot, put it in `{{ }}`.";
    return missing?.trim() ? `\`${missing}\` is missing here.` : "A space is missing here.";
  }
  if (type === "extra-content" && at.startsWith("}"))
    return "A brace in the text is written `\\}`.";
  if (type === "parse-error" && at.startsWith("{{"))
    return "A placeholder has one brace: `{$name}`. Two are for a whole message.";
  return MISTAKES[type] ?? message;
}

const MISTAKES: Record<string, string> = {
  "empty-token": "A name or a value is missing here.",
  "bad-escape": "A backslash stands only before `\\`, `{`, `|` or `}`.",
  "extra-content":
    "This does not belong here. A value with a space stands in bars, `|like this|`, and after `.input`, `.local` or `.match` the text stands in `{{ }}`.",
  "parse-error": "This cannot be read. A placeholder is `{$name}` or `{$count :number}`.",
  "bad-input-expression": "`.input` takes a variable: `.input {$count :number}`.",
  "duplicate-option-name": "This option is given twice.",
  "duplicate-attribute": "This attribute is given twice.",
  "key-mismatch": "A variant has as many keys as `.match` has variables.",
  "missing-fallback":
    "A variant with `*` for each key is missing: it is taken where no other fits.",
  "missing-selector-annotation":
    "`.match` has to know how this variable is compared. Declare it with a function: `.input {$count :number}`, or `:string`.",
  "duplicate-declaration": "This variable is already declared, or used, further up.",
  "duplicate-variant": "A variant above has the same keys.",
};

/** An option's values, or what may stand there. */
type Options = Record<string, string[]>;
interface Fun {
  what: string;
  kind: "number" | "date" | "text";
  options: Options;
}

const DIGITS = {
  minimumFractionDigits: ["0", "2"],
  maximumFractionDigits: ["0", "2"],
  minimumSignificantDigits: ["1"],
  maximumSignificantDigits: ["3"],
};
const GROUPS = { useGrouping: ["auto", "always", "never", "min2"] };
const NUMBER = {
  signDisplay: ["auto", "always", "exceptZero", "negative", "never"],
  ...GROUPS,
};
/** Which plural forms: those of a rank (1st, 2nd), or none. Without it, those of an amount. */
const SELECT = { select: ["ordinal", "exact"], minimumIntegerDigits: ["2"] };
const DATE = [
  "weekday",
  "day-weekday",
  "month-day",
  "month-day-weekday",
  "year-month-day",
  "year-month-day-weekday",
];
const LENGTH = ["long", "medium", "short"];
const PRECISION = ["hour", "minute", "second"];
const CLOCK = { hour12: ["true", "false"], timeZone: ["UTC"], timeZoneStyle: ["long", "short"] };

/** The functions of the specification. The last four are drafts there. */
export const FUNCTIONS: Record<string, Fun> = {
  number: {
    what: "A number as the language writes it. In `.match` its keys are numbers and plural forms.",
    kind: "number",
    options: { ...SELECT, ...DIGITS, ...NUMBER },
  },
  integer: {
    what: "A whole number: the value is rounded. In `.match` its keys are numbers and plural forms.",
    kind: "number",
    options: { ...SELECT, maximumSignificantDigits: ["3"], ...NUMBER },
  },
  offset: {
    what: "A number with something added or taken away, as in “Ada and 2 others”.",
    kind: "number",
    options: { add: ["1"], subtract: ["1"] },
  },
  percent: {
    what: "A part of one as a percentage: 0.25 is 25%.",
    kind: "number",
    options: { ...DIGITS, ...NUMBER },
  },
  currency: {
    what: "An amount of money. The option `currency` has to be there.",
    kind: "number",
    options: {
      currency: ["EUR", "USD", "JPY"],
      currencyDisplay: ["narrowSymbol", "symbol", "name", "code"],
      currencySign: ["accounting", "standard"],
      fractionDigits: ["auto", "0", "2"],
      ...GROUPS,
    },
  },
  string: {
    what: "A text as it is. In `.match` its keys are compared letter by letter.",
    kind: "text",
    options: {},
  },
  date: {
    what: "The date of a point in time.",
    kind: "date",
    options: { fields: DATE, length: LENGTH, calendar: ["gregory", "buddhist"], timeZone: ["UTC"] },
  },
  time: {
    what: "The time of day of a point in time.",
    kind: "date",
    options: { precision: PRECISION, ...CLOCK },
  },
  datetime: {
    what: "A point in time with its date and its time of day.",
    kind: "date",
    options: { dateFields: DATE, dateLength: LENGTH, timePrecision: PRECISION, ...CLOCK },
  },
  unit: {
    what: "A quantity with its unit. The option `unit` has to be there.",
    kind: "number",
    options: {
      unit: ["kilometer", "liter", "celsius", "kilometer-per-hour"],
      unitDisplay: ["short", "narrow", "long"],
      ...DIGITS,
      ...NUMBER,
    },
  },
};

/** The plural forms of CLDR; a language has some of them. */
export const FORMS = ["zero", "one", "two", "few", "many", "other"];
