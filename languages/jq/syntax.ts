/**
 * The words of jq's syntax, its formats and its own variables, for hover and
 * completion: `[word, how it is used, what it does]`. The texts are this
 * package's own.
 */
export const SYNTAX: [string, string, string][] = [
  [
    "if",
    "if condition then a elif condition then b else c end",
    "Chooses by a condition: false and null are false, everything else is true. Without `else`, the input passes unchanged.",
  ],
  ["then", "if condition then a else b end", "What runs if the condition is true."],
  [
    "elif",
    "if condition then a elif condition then b else c end",
    "Another condition, looked at if the ones before were false.",
  ],
  ["else", "if condition then a else b end", "What runs if no condition was true."],
  ["end", "if condition then a else b end", "Ends an `if`."],
  [
    "def",
    "def name(f; $x): body;",
    "Defines a function. `f` is a filter, run where the body names it; `$x` is a value.",
  ],
  [
    "as",
    "f as $x | body",
    "Runs the body once for each result of `f`, named `$x`. A pattern takes a value apart: `. as {name: $n, tags: [$first]}`.",
  ],
  [
    "reduce",
    "reduce f as $x (start; update)",
    "Folds the results of `f` into one value: the update sees the value so far as `.` and each result as `$x`.",
  ],
  [
    "foreach",
    "foreach f as $x (start; update; extract)",
    "As `reduce`, but gives every value on the way, or what `extract` makes of it.",
  ],
  [
    "try",
    "try f catch handler",
    "Runs `f`, and if it fails the handler, which gets the message. `f?` is `try f` with no handler: it gives nothing for an error.",
  ],
  [
    "catch",
    "try f catch handler",
    "What runs if the `try` before it fails; its input is the error's message.",
  ],
  ["label", "label $out | … | break $out", "Marks a place that `break` ends."],
  ["break", "break $out", "Ends the `label` of that name: it gives no more results."],
  ["and", "a and b", "True if both are."],
  ["or", "a or b", "True if either is. For a default value use `//`."],
  ["import", 'import "path" as name;', "Loads a module; there are none here."],
  ["include", 'include "path";', "Loads a module into the filter; there are none here."],
  [
    "//",
    "a // b",
    "The results of `a` that are neither false nor null, or `b` if there are none: a default value.",
  ],
  ["?//", "f as [$x] ?// $x | body", "Another pattern to try if the one before does not fit."],
  ["|=", ".a |= f", "Changes a value in place: `.a` becomes what `f` makes of it."],
  ["..", "..", "Every value inside the input, itself first: `recurse`."],
];

/** The formats: `@csv` on an array, `@base64 "text \(value)"` in a string. */
export const FORMATS: [string, string][] = [
  ["@text", "The value as text: `tostring`."],
  ["@json", "The value as JSON text."],
  ["@csv", "An array as a line of CSV, its strings in double quotes. With `-r` for the bare line."],
  ["@tsv", "An array as a line of values between tabs."],
  ["@html", "Text with `<`, `>`, `&` and quotes escaped for HTML."],
  ["@uri", "Text with all but letters, digits and `-_.~` escaped as `%XX`."],
  ["@urid", "Text with its `%XX` read back."],
  ["@sh", "Text, or an array of it, quoted for a POSIX shell."],
  ["@base64", "Text in Base64."],
  ["@base64d", "Base64 read back as text."],
  ["@base32", "Text in Base32."],
  ["@base32d", "Base32 read back as text."],
];

/** The variables every filter has. */
export const VARIABLES: [string, string][] = [
  ["$ENV", "The environment as an object: empty here, where there is none."],
  [
    "$ARGS",
    "What the arguments give: `$ARGS.named` from `--arg`, `$ARGS.positional` from `--args`.",
  ],
  ["$__loc__", 'The place of this word in the filter: `{"file": …, "line": …}`.'],
];
