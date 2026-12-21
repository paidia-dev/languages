/**
 * What each of jq's builtin functions does, in a line. The texts are this
 * package's own, not the manual's (its licence is CC BY 3.0). table.ts joins
 * them to the functions the built jq has, and fails if one is missing.
 *
 * A signature names what a function takes: `f` a filter, run on each value it
 * is applied to, `$x` a value.
 */

/** A function as the package ships it (`functions.json`). */
export interface Builtin {
  name: string;
  /** `map(f)`; several where a name has several forms. */
  signatures: string[];
  summary: string;
}

/** `[signatures, what it does]`; one entry for all of a name's forms. */
export const BUILTINS: [string, string][] = [
  // Choosing and walking.
  ["select(f)", "Passes its input on if `f` gives true, and gives nothing if not."],
  ["empty", "Gives nothing at all."],
  ["map(f)", "Applies `f` to each element of an array, and collects the results."],
  [
    "map_values(f)",
    "Applies `f` to each value of an object or array, and keeps the keys. An element for which `f` gives nothing is removed.",
  ],
  [
    "recurse | recurse(f) | recurse(f; condition)",
    "The input, then what `f` gives for it, again and again: by default every value inside it, as `..` does.",
  ],
  ["walk(f)", "Applies `f` to every value inside the input, the innermost first."],
  ["path(f)", "The paths, as arrays of keys, that `f` selects in the input."],
  [
    "paths | paths(f)",
    "The paths of every value inside the input, or of those for which `f` gives true.",
  ],
  ["getpath($path)", "The value at a path, null if there is none."],
  ["setpath($path; $value)", "The input with another value at a path."],
  ["delpaths($paths)", "The input without the values at an array of paths."],
  ["del(f)", "The input without what `f` selects: `del(.a, .b[0])`."],
  ["pick(f)", "The input reduced to what `f` selects, each value in its place."],
  ["first | first(f)", "The first element of an array, or the first result of `f`."],
  ["last | last(f)", "The last element of an array, or the last result of `f`."],
  ["nth($n) | nth($n; f)", "The element at an index, from 0, or that result of `f`."],
  ["limit($n; f)", "The first `$n` results of `f`."],
  ["skip($n; f)", "The results of `f` after the first `$n`."],
  [
    "until(condition; f)",
    "Applies `f` again and again until the condition gives true, and gives that value.",
  ],
  [
    "while(condition; f)",
    "The input and what `f` makes of it, again and again, as long as the condition gives true.",
  ],
  [
    "repeat(f)",
    "The input and what `f` makes of it, again and again, without an end: use it in `limit` or `first`.",
  ],
  [
    "range($end) | range($from; $end) | range($from; $end; $step)",
    "The numbers from 0, or `$from`, up to below `$end`.",
  ],
  ["isempty(f)", "Whether `f` gives nothing."],

  // Arrays and objects.
  [
    "length",
    "The length: of a string in characters, of an array or object in elements; the absolute value of a number; 0 for null.",
  ],
  ["keys", "The keys of an object, sorted, or the indices of an array."],
  ["keys_unsorted", "The keys of an object in the order they have in it."],
  ["has($key)", "Whether an object has a key, or an array an index."],
  [
    "in($object)",
    "Whether the input is a key of the object, or an index of the array: `has` the other way round.",
  ],
  [
    "contains($x)",
    "Whether `$x` is inside the input: a substring, or for arrays and objects every part of `$x` somewhere in it.",
  ],
  ["inside($x)", "Whether the input is inside `$x`: `contains` the other way round."],
  [
    "add | add(f)",
    "The sum of an array's elements, or of what `f` gives: numbers are added, strings and arrays joined, objects merged.",
  ],
  ["any | any(f) | any(generator; f)", "Whether one element of an array is true, or `f` of it."],
  ["all | all(f) | all(generator; f)", "Whether every element of an array is true, or `f` of it."],
  [
    "sort",
    "Sorts an array. Null comes first, then false, true, numbers, strings, arrays and objects.",
  ],
  ["sort_by(f)", "Sorts an array by what `f` gives for each element: `sort_by(.name, .age)`."],
  ["group_by(f)", "An array of arrays: the elements for which `f` gives the same, sorted by it."],
  ["unique", "An array's elements, sorted, each once."],
  ["unique_by(f)", "One element for each result of `f`, sorted by it."],
  ["min", "The smallest element of an array."],
  ["max", "The largest element of an array."],
  ["min_by(f)", "The element for which `f` gives the smallest result."],
  ["max_by(f)", "The element for which `f` gives the largest result."],
  ["reverse", "An array backwards."],
  [
    "flatten | flatten($depth)",
    "Puts the elements of nested arrays into one, at every depth or down to `$depth`.",
  ],
  [
    "transpose",
    "Turns the rows of an array of arrays into columns; a short row is filled with null.",
  ],
  [
    "combinations | combinations($n)",
    "Every way to take one element from each of several arrays, or `$n` elements from one.",
  ],
  ["to_entries", 'An object as an array of `{"key": …, "value": …}`.'],
  ["from_entries", "An object made of such an array; `name` for `key` works too."],
  [
    "with_entries(f)",
    "`to_entries`, `f` on each, and `from_entries`: changes the keys and values of an object.",
  ],
  ["bsearch($x)", "The index of `$x` in a sorted array, or `-1 - i` with the index it would have."],
  [
    "INDEX(f) | INDEX(stream; f)",
    "An object of the elements, each under the key `f` gives for it.",
  ],
  [
    "IN(stream) | IN(source; stream)",
    "Whether the input, or something of `source`, is among what the stream gives.",
  ],
  [
    "JOIN($index; f) | JOIN($index; stream; f) | JOIN($index; stream; f; join)",
    "Pairs each element with the one `$index`, made by `INDEX`, has under the key `f` gives.",
  ],

  // Types.
  [
    "type",
    'The name of the type: `"null"`, `"boolean"`, `"number"`, `"string"`, `"array"` or `"object"`.',
  ],
  [
    "not",
    "True for false and null, false for everything else. It takes no argument: `. == 1 | not`.",
  ],
  ["arrays", "The input if it is an array, nothing if not."],
  ["objects", "The input if it is an object, nothing if not."],
  ["iterables", "The input if it is an array or an object, nothing if not."],
  ["scalars", "The input if it is neither an array nor an object, nothing if it is."],
  ["booleans", "The input if it is true or false, nothing if not."],
  ["numbers", "The input if it is a number, nothing if not."],
  ["strings", "The input if it is a string, nothing if not."],
  ["nulls", "The input if it is null, nothing if not."],
  ["values", "The input if it is not null, nothing if it is."],
  ["finites", "The input if it is a finite number, nothing if not."],
  ["normals", "The input if it is a normal number, nothing if not."],

  // Strings.
  ["tostring", "A string as it is, any other value as JSON text."],
  ["tonumber", "The number a string spells; an error if it spells none."],
  ["toboolean", 'The boolean `"true"` or `"false"` spells; an error for any other string.'],
  ["tojson", "A value as JSON text."],
  ["fromjson", "The value that JSON text spells."],
  ["ascii_downcase", "The string with its letters A to Z made small."],
  ["ascii_upcase", "The string with its letters a to z made capital."],
  ["trim", "The string without white space at its start and end."],
  ["ltrim", "The string without white space at its start."],
  ["rtrim", "The string without white space at its end."],
  ["trimstr($s)", "The string without `$s` at its start and end."],
  ["ltrimstr($s)", "The string without `$s` at its start, if it has it."],
  ["rtrimstr($s)", "The string without `$s` at its end, if it has it."],
  ["startswith($s)", "Whether the string starts with `$s`."],
  ["endswith($s)", "Whether the string ends with `$s`."],
  [
    "split($separator) | split($regex; $flags)",
    "The parts of a string between separators, as an array. With flags the first is a regular expression.",
  ],
  [
    "splits($regex) | splits($regex; $flags)",
    "The parts of a string between matches, one after the other.",
  ],
  [
    "join($separator)",
    "Joins an array into one string. Numbers and booleans are written out, null is empty.",
  ],
  ["explode", "A string as an array of code points."],
  ["implode", "An array of code points as a string."],
  ["utf8bytelength", "The length of a string in bytes of UTF-8."],
  [
    "index($s)",
    "The first place of a string in the input, or of an element in an array; null if there is none.",
  ],
  [
    "rindex($s)",
    "The last place of a string in the input, or of an element in an array; null if there is none.",
  ],
  ["indices($s)", "Every place of a string in the input, or of an element in an array."],
  ["format($name)", 'What the format of that name makes of the input: `format("csv")` is `@csv`.'],

  // Regular expressions.
  [
    "test($regex) | test($regex; $flags)",
    "Whether a regular expression matches somewhere in the string. Flags: `g` every match, `i` small and capital alike, `x` with spaces and comments, `n` no empty matches.",
  ],
  [
    "match($regex) | match($regex; $flags)",
    "The match as an object: its offset, length, text and captures.",
  ],
  [
    "capture($regex) | capture($regex; $flags)",
    "An object of the named groups `(?<name>…)` of a match.",
  ],
  [
    "scan($regex) | scan($regex; $flags)",
    "The text of every match, or an array of its groups if it has any.",
  ],
  [
    "sub($regex; replacement) | sub($regex; replacement; $flags)",
    'Replaces the first match. The replacement sees the named groups: `"\\(.name)"`.',
  ],
  [
    "gsub($regex; replacement) | gsub($regex; replacement; $flags)",
    'Replaces every match. The replacement sees the named groups: `"\\(.name)"`.',
  ],

  // Errors and control.
  [
    "error | error($message)",
    "Stops with an error, its message the input or `$message`; `try … catch` catches it.",
  ],
  ["halt", "Ends the program at once."],
  ["halt_error | halt_error($status)", "Prints the input as an error and ends the program."],
  [
    "debug | debug(message)",
    "Passes the input on, and prints it, or the message, beside the output.",
  ],
  ["stderr", "Passes the input on, and prints it beside the output as it is."],

  // Input.
  ["input", "The next value of the input; an error if there is none."],
  ["inputs", "The rest of the input's values. With `-n`, all of them: `reduce inputs as $x …`."],
  ["input_line_number", "The line of the input jq has read up to."],
  ["input_filename", "The name of the file being read; null here, where there are none."],
  ["env", "The environment as an object: empty here, where there is none. `$ENV` is the same."],

  // Streams of paths.
  ["tostream", "The input as a stream of `[path, value]`, the form of `--stream`."],
  ["fromstream(stream)", "The values such a stream spells."],
  [
    "truncate_stream(stream)",
    "A stream with the first keys of each path cut off, as many as the input says: `1 | truncate_stream(…)`.",
  ],

  // Dates: seconds since 1970, or `broken down' into an array.
  ["now", "The time, in seconds since 1970."],
  ["todate", 'Seconds since 1970 as `"2026-01-31T12:00:00Z"`.'],
  ["fromdate", "Such a date in seconds since 1970."],
  ["todateiso8601", 'Seconds since 1970 as `"2026-01-31T12:00:00Z"`; `todate` is the same.'],
  ["fromdateiso8601", "Such a date in seconds since 1970; `fromdate` is the same."],
  ["strftime($format)", 'A time as text in a C format, in UTC: `strftime("%d %B %Y")`.'],
  ["strflocaltime($format)", "A time as text in a C format, in the local time; here that is UTC."],
  ["strptime($format)", "Reads a time in a C format into its parts."],
  [
    "gmtime",
    "Seconds since 1970 as parts: year, month from 0, day, hours, minutes, seconds, weekday, day of the year.",
  ],
  ["localtime", "Seconds since 1970 as parts, in the local time; here that is UTC."],
  ["mktime", "A time in parts as seconds since 1970."],

  // Numbers.
  ["floor", "Rounds down."],
  ["ceil", "Rounds up."],
  ["round", "Rounds to the nearest integer, a half away from 0."],
  ["trunc", "Rounds towards 0."],
  ["rint", "Rounds to the nearest integer, a half to the even one."],
  ["nearbyint", "Rounds to the nearest integer, a half to the even one."],
  ["abs", "The absolute value."],
  ["fabs", "The absolute value, as a floating-point number."],
  ["sqrt", "The square root."],
  ["cbrt", "The cube root."],
  ["pow($x; $y)", "`$x` to the power of `$y`."],
  ["exp", "e to the power of the input."],
  ["exp2", "2 to the power of the input."],
  ["exp10", "10 to the power of the input."],
  ["expm1", "`exp` less 1, exact for small numbers."],
  ["log", "The natural logarithm."],
  ["log2", "The logarithm to base 2."],
  ["log10", "The logarithm to base 10."],
  ["log1p", "The natural logarithm of the input plus 1, exact for small numbers."],
  ["logb", "The exponent of the number, as a power of 2."],
  ["sin", "The sine of an angle in radians."],
  ["cos", "The cosine of an angle in radians."],
  ["tan", "The tangent of an angle in radians."],
  ["asin", "The arc sine, in radians."],
  ["acos", "The arc cosine, in radians."],
  ["atan", "The arc tangent, in radians."],
  ["atan2($y; $x)", "The angle of the point `$x`, `$y`, in radians."],
  ["sinh", "The hyperbolic sine."],
  ["cosh", "The hyperbolic cosine."],
  ["tanh", "The hyperbolic tangent."],
  ["asinh", "The inverse hyperbolic sine."],
  ["acosh", "The inverse hyperbolic cosine."],
  ["atanh", "The inverse hyperbolic tangent."],
  ["hypot($x; $y)", "The square root of the sum of the two squares."],
  ["fmin($x; $y)", "The smaller of two numbers."],
  ["fmax($x; $y)", "The larger of two numbers."],
  ["fdim($x; $y)", "`$x - $y`, or 0 if that is negative."],
  ["fma($x; $y; $z)", "`$x * $y + $z`, rounded once."],
  ["fmod($x; $y)", "The remainder of a division, with the sign of `$x`."],
  [
    "remainder($x; $y)",
    "The remainder of a division whose quotient is rounded to the nearest integer.",
  ],
  ["drem($x; $y)", "The remainder of a division whose quotient is rounded to the nearest integer."],
  ["copysign($x; $y)", "`$x` with the sign of `$y`."],
  ["nextafter($x; $y)", "The number next to `$x` towards `$y`."],
  ["nexttoward($x; $y)", "The number next to `$x` towards `$y`."],
  ["frexp", "The number as `[fraction, exponent]`, a power of 2."],
  ["ldexp($x; $n)", "`$x` times 2 to the power of `$n`."],
  ["scalb($x; $n)", "`$x` times 2 to the power of `$n`."],
  ["scalbln($x; $n)", "`$x` times 2 to the power of `$n`."],
  ["modf", "The number as `[fraction, integer]`."],
  ["significand", "The number scaled by a power of 2 to be between 1 and 2."],
  ["lgamma", "The logarithm of the gamma function."],
  ["lgamma_r", "The logarithm of the gamma function, and its sign, as an array."],
  ["tgamma", "The gamma function."],
  ["erf", "The error function."],
  ["erfc", "1 less the error function."],
  ["j0", "The Bessel function of the first kind, order 0."],
  ["j1", "The Bessel function of the first kind, order 1."],
  ["jn($n; $x)", "The Bessel function of the first kind, order `$n`."],
  ["y0", "The Bessel function of the second kind, order 0."],
  ["y1", "The Bessel function of the second kind, order 1."],
  ["yn($n; $x)", "The Bessel function of the second kind, order `$n`."],
  ["infinite", "The infinite number; printed as the largest one, as JSON has none."],
  ["nan", "Not a number; printed as null."],
  ["isinfinite", "Whether the number is infinite."],
  ["isnan", "Whether the input is `nan`."],
  ["isfinite", "Whether the input is a finite number."],
  ["isnormal", "Whether the number is normal: not 0, infinite, `nan` or tiny."],

  // jq itself.
  ["builtins", 'The names of all builtin functions, each with its number of arguments: `"map/1"`.'],
  [
    "have_decnum",
    "Whether jq was built with decimal numbers, which keep a long number's digits: true here.",
  ],
  ["have_literal_numbers", "Whether numbers keep the digits they were written with: true."],
  ["modulemeta", "What a module of that name says of itself; there are no modules here."],
  ["get_search_list", "The directories modules would come from."],
  ["get_jq_origin", "The directory jq is in; it has none here."],
  ["get_prog_origin", "The directory of the program; it has none here."],
];
