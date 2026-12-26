/**
 * What the editor knows of Lua's standard library, for hover and completion:
 * each function's signature, as the reference manual (§6) writes it, and a
 * line of what it does. Only what a program in the playground can use: there
 * are no files and no other processes.
 */

export interface Doc {
  /** `print`, `string.rep`. */
  name: string;
  /** What kind of thing it is: a function, or a value. */
  kind: "function" | "value";
  /** `string.rep (s, n [, sep])` for a function, the name itself for a value. */
  signature: string;
  summary: string;
}

/** Name, signature and summary, one entry per line of the table below. */
const ENTRIES: [string, string, string][] = [
  [
    "assert",
    "(v [, message])",
    "Raises an error if v is false or nil, else returns all its arguments.",
  ],
  [
    "collectgarbage",
    "([opt [, arg]])",
    'Controls the garbage collector: "collect", "count", "step", "incremental", "generational".',
  ],
  [
    "error",
    "(message [, level])",
    "Raises message as an error; level says whose position is added to it.",
  ],
  ["getmetatable", "(object)", "Returns the object's metatable, or its __metatable field."],
  ["ipairs", "(t)", "Returns an iterator over t[1], t[2], … up to the first nil."],
  [
    "load",
    "(chunk [, chunkname [, mode [, env]]])",
    "Compiles a string or a function's pieces into a function, or returns nil and a message.",
  ],
  [
    "next",
    "(table [, index])",
    "Returns the next key and value after index; the primitive under pairs.",
  ],
  ["pairs", "(t)", "Returns an iterator over all of t's keys and values, or t's __pairs."],
  [
    "pcall",
    "(f [, arg1, ···])",
    "Calls f in protected mode: true and its results, or false and the error.",
  ],
  [
    "print",
    "(···)",
    "Writes its arguments, converted by tostring and separated by tabs, then a newline.",
  ],
  ["rawequal", "(v1, v2)", "Compares two values without metamethods."],
  ["rawget", "(table, index)", "Gets table[index] without metamethods."],
  ["rawlen", "(v)", "Returns the length of a table or string without metamethods."],
  ["rawset", "(table, index, value)", "Sets table[index] = value without metamethods."],
  [
    "require",
    "(modname)",
    "Loads the module of that name, once, and returns its value: a library of this playground's.",
  ],
  [
    "select",
    "(n, ···)",
    'From the n-th extra argument on; with "#", the number of extra arguments.',
  ],
  [
    "setmetatable",
    "(table, metatable)",
    "Sets the table's metatable (nil removes it) and returns the table.",
  ],
  ["tonumber", "(e [, base])", "Converts e to a number, or returns nil."],
  ["tostring", "(v)", "Converts v to a string, using its __tostring or __name."],
  [
    "type",
    "(v)",
    'Returns v\'s type: "nil", "number", "string", "boolean", "table", "function", "thread" or "userdata".',
  ],
  [
    "warn",
    "(msg1, ···)",
    'Emits a warning from the concatenated messages; "@on" and "@off" switch warnings.',
  ],
  [
    "xpcall",
    "(f, msgh [, arg1, ···])",
    "Like pcall, but calls msgh with the error, in the context of the error.",
  ],
  ["_G", "", "The global environment: a table whose fields are the global variables."],
  ["_VERSION", "", "The running Lua's version, as a string."],

  [
    "string.byte",
    "(s [, i [, j]])",
    "Returns the byte codes of s[i..j] (default: the first character).",
  ],
  ["string.char", "(···)", "Returns a string of the given byte codes."],
  ["string.dump", "(function [, strip])", "Returns a binary string of the function, for load."],
  [
    "string.find",
    "(s, pattern [, init [, plain]])",
    "Returns the start and end of the first match of pattern in s, with its captures, or nil.",
  ],
  [
    "string.format",
    "(formatstring, ···)",
    "Formats its arguments by a printf-like string: %d %s %q %x %f %g %5.2f …",
  ],
  [
    "string.gmatch",
    "(s, pattern [, init])",
    "Returns an iterator over the matches (or captures) of pattern in s.",
  ],
  [
    "string.gsub",
    "(s, pattern, repl [, n])",
    "Replaces the matches of pattern by a string, table or function; returns the result and the count.",
  ],
  ["string.len", "(s)", "Returns the length of s in bytes."],
  ["string.lower", "(s)", "Returns s with every letter in lower case."],
  [
    "string.match",
    "(s, pattern [, init])",
    "Returns the captures of the first match of pattern in s, or nil.",
  ],
  ["string.pack", "(fmt, v1, v2, ···)", "Returns the values packed into a binary string by fmt."],
  ["string.packsize", "(fmt)", "Returns the size of a string packed by fmt."],
  ["string.rep", "(s, n [, sep])", "Returns s repeated n times, separated by sep."],
  ["string.reverse", "(s)", "Returns s reversed."],
  [
    "string.sub",
    "(s, i [, j])",
    "Returns the substring from i to j (negative counts from the end).",
  ],
  [
    "string.unpack",
    "(fmt, s [, pos])",
    "Returns the values packed in s by fmt, and the next position.",
  ],
  ["string.upper", "(s)", "Returns s with every letter in upper case."],

  ["table.concat", "(list [, sep [, i [, j]]])", "Returns list[i] .. sep .. list[i+1] … list[j]."],
  [
    "table.create",
    "(sizeseq [, sizerest])",
    "Returns an empty table with room for sizeseq array items and sizerest other fields.",
  ],
  [
    "table.insert",
    "(list, [pos,] value)",
    "Inserts value at pos (default: the end), shifting up the rest.",
  ],
  [
    "table.move",
    "(a1, f, e, t [, a2])",
    "Copies a1[f..e] to a2[t..] (default a2: a1) and returns a2.",
  ],
  ["table.pack", "(···)", "Returns a table of the arguments, with the count in field n."],
  [
    "table.remove",
    "(list [, pos])",
    "Removes and returns list[pos] (default: the last), shifting down the rest.",
  ],
  [
    "table.sort",
    "(list [, comp])",
    "Sorts list in place; comp(a, b) says whether a goes first (default: <).",
  ],
  ["table.unpack", "(list [, i [, j]])", "Returns list[i], …, list[j] (default: 1 to #list)."],

  ["math.abs", "(x)", "Returns the absolute value of x."],
  ["math.acos", "(x)", "Returns the arc cosine of x, in radians."],
  ["math.asin", "(x)", "Returns the arc sine of x, in radians."],
  ["math.atan", "(y [, x])", "Returns the arc tangent of y/x, in radians, by the signs of both."],
  ["math.ceil", "(x)", "Returns the smallest integer not less than x."],
  ["math.cos", "(x)", "Returns the cosine of x, in radians."],
  ["math.deg", "(x)", "Converts radians to degrees."],
  ["math.exp", "(x)", "Returns e to the power x."],
  ["math.floor", "(x)", "Returns the largest integer not greater than x."],
  ["math.fmod", "(x, y)", "Returns the remainder of x / y, rounded towards zero."],
  ["math.huge", "", "The float positive infinity."],
  ["math.log", "(x [, base])", "Returns the logarithm of x in base (default: e)."],
  ["math.max", "(x, ···)", "Returns the largest argument."],
  ["math.maxinteger", "", "The largest integer, 2^63 - 1."],
  ["math.min", "(x, ···)", "Returns the smallest argument."],
  ["math.mininteger", "", "The smallest integer, -2^63."],
  ["math.modf", "(x)", "Returns the integral part of x and its fractional part."],
  ["math.pi", "", "The value of π."],
  ["math.rad", "(x)", "Converts degrees to radians."],
  [
    "math.random",
    "([m [, n]])",
    "A pseudo-random float in [0, 1), or an integer in [1, m] or [m, n].",
  ],
  ["math.randomseed", "([x [, y]])", "Seeds the generator; with no argument, randomly."],
  ["math.sin", "(x)", "Returns the sine of x, in radians."],
  ["math.sqrt", "(x)", "Returns the square root of x."],
  ["math.tan", "(x)", "Returns the tangent of x, in radians."],
  ["math.tointeger", "(x)", "Returns x as an integer if it has an integer value, else nil."],
  ["math.type", "(x)", 'Returns "integer", "float", or nil if x is not a number.'],
  ["math.ult", "(m, n)", "Whether the integer m is below n, comparing them as unsigned."],

  ["utf8.char", "(···)", "Returns a UTF-8 string of the given code points."],
  [
    "utf8.charpattern",
    "",
    'The pattern "[\\0-\\x7F\\xC2-\\xFD][\\x80-\\xBF]*", which matches one UTF-8 character.',
  ],
  [
    "utf8.codepoint",
    "(s [, i [, j [, lax]]])",
    "Returns the code points of the characters starting between i and j.",
  ],
  ["utf8.codes", "(s [, lax])", "Returns an iterator over the positions and code points of s."],
  [
    "utf8.len",
    "(s [, i [, j [, lax]]])",
    "Returns the number of characters in s[i..j], or nil and the position of an invalid byte.",
  ],
  [
    "utf8.offset",
    "(s, n [, i])",
    "Returns the byte position of the n-th character counted from position i.",
  ],

  ["os.clock", "()", "Returns the CPU time the program has used, in seconds."],
  [
    "os.date",
    "([format [, time]])",
    'Formats a time (default: now) as a string or, for "*t", a table.',
  ],
  ["os.difftime", "(t2, t1)", "Returns the seconds from t1 to t2."],
  ["os.getenv", "(varname)", "Returns an environment variable's value; always nil here."],
  [
    "os.exit",
    "([code [, close]])",
    "Ends the program: well with no code, 0 or true, and as an error with another.",
  ],
  [
    "os.time",
    "([table])",
    "Returns the current time, or the time of a table with year, month, day …",
  ],

  ["io.lines", "()", "Returns an iterator over the lines of the standard input."],
  [
    "io.read",
    "(···)",
    'Reads from the standard input, a line if no format is given; "n" reads a number and "a" the rest. Returns nil at its end.',
  ],
  ["io.write", "(···)", "Writes its string and number arguments to standard output."],
  ["io.stdin", "", "Standard input; stdin:read(…) and stdin:lines(…) read it."],
  [
    "io.stdin:lines",
    "(···)",
    "Returns an iterator that reads by the formats, a line if none is given.",
  ],
  ["io.stdin:read", "(···)", "Reads by the formats, as io.read does."],
  ["io.stdout", "", "Standard output; stdout:write(…) writes to the output."],
  ["io.stdout:write", "(···)", "Writes its string and number arguments, and returns the stream."],
  ["io.stderr", "", "Standard error; stderr:write(…) writes to the output as an error."],
  ["io.stderr:write", "(···)", "Writes its string and number arguments, and returns the stream."],

  [
    "coroutine.close",
    "(co)",
    "Closes a suspended or dead coroutine and its pending to-be-closed variables.",
  ],
  ["coroutine.create", "(f)", "Creates a coroutine of function f and returns it."],
  ["coroutine.isyieldable", "([co])", "Whether the coroutine can yield."],
  [
    "coroutine.resume",
    "(co [, val1, ···])",
    "Starts or continues the coroutine; returns true and its yields, or false and the error.",
  ],
  ["coroutine.running", "()", "Returns the running coroutine and whether it is the main one."],
  ["coroutine.status", "(co)", 'Returns "running", "suspended", "normal" or "dead".'],
  [
    "coroutine.wrap",
    "(f)",
    "Returns a function that resumes a new coroutine of f, and raises its errors.",
  ],
  [
    "coroutine.yield",
    "(···)",
    "Suspends the running coroutine; its arguments are resume's results.",
  ],

  [
    "debug.getinfo",
    "([thread,] f [, what])",
    "Returns a table about a function or a stack level: currentline, short_src, name …",
  ],
  [
    "debug.traceback",
    "([thread,] [message [, level]])",
    "Returns the message with a stack traceback.",
  ],
];

/** Every documented name, in the manual's order. */
export const DOCS: readonly Doc[] = ENTRIES.map(([name, args, summary]) => ({
  name,
  kind: args === "" ? "value" : "function",
  signature: args === "" ? name : `${name} ${args}`,
  summary,
}));

const BY_NAME = new Map(DOCS.map((d) => [d.name, d]));

/** The libraries, as a program names them. */
export const LIBRARIES = ["string", "table", "math", "utf8", "os", "io", "coroutine", "debug"];

/** The documentation of `name` (`print`, `string.rep`). */
export function doc(name: string): Doc | undefined {
  return BY_NAME.get(name);
}

/**
 * The entries of one library, by their short names: `members("string")` has `rep`. After a colon
 * those of a stream: `members("io.stdin", ":")` has `read`.
 */
export function members(library: string, mark = "."): { short: string; doc: Doc }[] {
  const prefix = `${library}${mark}`;
  return DOCS.filter((d) => d.name.startsWith(prefix))
    .map((d) => ({ short: d.name.slice(prefix.length), doc: d }))
    .filter(({ short }) => !short.includes(":"));
}

/** The global functions and values, and the libraries. */
export function globals(): Doc[] {
  return DOCS.filter((d) => !d.name.includes("."));
}

export const KEYWORDS = [
  "and",
  "break",
  "do",
  "else",
  "elseif",
  "end",
  "false",
  "for",
  "function",
  "goto",
  "if",
  "in",
  "local",
  "nil",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "true",
  "until",
  "while",
];
