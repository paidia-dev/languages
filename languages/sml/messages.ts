/**
 * SOSML's messages in plain words. The ones that name the fault stay; those that
 * only joke, or say it in a joke, are replaced here. Only what a pattern matches is
 * replaced, so it matches all of the joke. What is not listed and is an internal
 * error of the interpreter says so, with SOSML's text after it.
 */
const PLAIN: [RegExp, string][] = [
  [/^"([^"]*)", whoa, it's (?:over|under) "(-?\d+)"\.$/, "$1 does not fit in an int of 31 bits."],
  [
    /^More input, I'm starving\. ~nyan\.$/,
    "The declaration is incomplete: more input is expected.",
  ],
  [/^(?:.*Da~ango.*|This string will never end\.)$/, "The string is not closed."],
  [/^And it's just not enough\.$/, "The comment is not closed."],
  [
    /^Nnaaa~ .*$/,
    "A type abbreviation cannot take the name of a datatype or a built-in type, and abstype is not supported here.",
  ],
  [/^Who is "withtype"\?$/, '"withtype" is not supported here.'],
  [/^Why would you try to rebind "="\?$/, '"=" cannot be bound again.'],
  [
    /^I am not interested in real constants such as "([^"]*)" appearing in patterns\.$/,
    "A pattern cannot hold a real constant ($1).",
  ],
  [/^Nyaboron is sad\. Did you forget a function name\?$/, "The function has no name."],
  [
    /^Cute little infix identifiers such as "(.*)" sure should play somewhere else\.$/,
    'The infix identifier $1 needs "op" here.',
  ],
  [
    /^Functions need arguments to survive\. Rely on "val" instead\.$/,
    'A function needs an argument. Use "val" for a value.',
  ],
  [/^Different number of arguments\.$/, "The clauses take different numbers of arguments."],
  [
    /^Raising anything but exceptions will only raise exceptions: /,
    'Only a value of type "exn" can be raised: ',
  ],
  [
    /^Vectors like only vectors, not "(.*)"\. Stay cool\.$/,
    'A vector pattern matches a vector, not "$1".',
  ],
  [/^My brain trembles; too much circularity\.$/, "The types of the declaration are circular."],
  [
    /^All declarations are equal, but some declarations are more equal than others\.$/,
    "The declaration is not supported here.",
  ],
  [
    /^I will not let a duplicate type variable name "([^"]*)" disturb my Happy Sugar Life\.$/,
    'The type variable "$1" is declared twice.',
  ],
  [
    /^I'm not interested in duplicate type variable names such as "([^"]*)"\.$/,
    'The type variable "$1" is declared twice.',
  ],
  [
    /^How should I know whether "[\s\S]*" is exhaustive\?[\s\S]*$/,
    "It is not checked whether these patterns cover every case.",
  ],
  [/^You simply cannot rebind "(.*)"\.$/, '"$1" cannot be bound again.'],
  [
    /^You simply cannot match (?:predefined functions|function values)\.$/,
    "A function cannot be matched.",
  ],
  [
    /^No matter from which end you start eating this pattern,[\s\S]*$/,
    "The layered pattern is not valid.",
  ],
  [/^Expected a type varible\.$/, "Expected a type variable."],
];

/** The message for the word constant `text`, which SOSML's lexer refuses as it does an int. */
export const wordTooLarge = (text: string) =>
  `${text} is too large: a word constant goes up to 0wx3FFFFFFF here.`;

/** `message` as this package shows it. `internal`: SOSML calls it a fault of its own. */
export function plainMessage(message: string, internal: boolean): string {
  const text = message.trim().replaceAll(" → ", " -> ");
  for (const [pattern, plain] of PLAIN) if (pattern.test(text)) return text.replace(pattern, plain);
  return internal ? `The interpreter failed on this declaration (${text}).` : text;
}
