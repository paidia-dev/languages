/**
 * Parts of the Basis library that SOSML lacks and that a page can have, added to its first
 * state: `Bool`, `Word`, `ListPair`, `StringCvt`, `TextIO`, and more of `Int`, `Real`,
 * `Char` and `String`. They are written in SML. What SML cannot say (the digits of a number) is a
 * function in TypeScript, in a structure `Native` that is taken out again once the SML has
 * bound its members.
 *
 * With SOSML's own `Array`, `List`, `Math`, `Option` and `Vector` these are the structures there
 * are, each without its rarer functions (every `scan`, say). Not possible here, or not without a
 * change of SOSML: `IntInf` (SOSML's literals and operators know no third kind of integer),
 * `Array2` (SOSML mixes up its type with `Array`'s), `OS` and the files of `TextIO` (there is no
 * system; its `stdIn` is the text that the page gives a run).
 */
import { realText, sml } from "./engine.ts";
import {
  type Interpreter,
  type Options,
  type PredefinedFunction,
  STDERR,
  type State,
  type Type,
  type Value,
} from "./sosml.ts";

/** What a native function gives: a value, or the name of the Basis exception it raises. */
type Result = number | string | boolean | { raises: string };
type Kind = "int" | "word" | "real" | "string" | "bool";
type Raw = number | string | boolean;

const MAX_INT = 1073741823;

function asInt(value: number): Result {
  if (Number.isNaN(value)) return { raises: "Domain" };
  return Math.abs(value) > MAX_INT && value !== -MAX_INT - 1 ? { raises: "Overflow" } : value;
}

function halfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  return rest > 0.5 || (rest === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
}

/** A number at the start of `text` in `radix`, as `fromString` reads it: spaces, a sign, digits. */
function digitsOf(text: string, radix: number): number | undefined {
  const digit = radix === 16 ? "[\\da-fA-F]" : `[0-${radix - 1}]`;
  const prefix = radix === 16 ? "(?:0[xX](?=[\\da-fA-F]))?" : "";
  const match = new RegExp(`^\\s*([+~-]?)${prefix}(${digit}+)`).exec(text);
  if (!match) return undefined;
  const value = Number.parseInt(match[2] ?? "", radix);
  return match[1] === "~" || match[1] === "-" ? -value : value;
}

const WORD = /^\s*(?:0wx|0wX|0x|0X)?([\da-fA-F]+)/;
const REAL = /^\s*([+~-]?)(?:(inf(?:inity)?|nan)|(\d+(?:\.\d+)?|\.\d+)(?:[eE]([+~-]?\d+))?)/i;

function realOf(text: string): number | undefined {
  const match = REAL.exec(text);
  if (!match) return undefined;
  const [, sign, name, digits, exponent = "0"] = match;
  const size = name
    ? name.toLowerCase() === "nan"
      ? Number.NaN
      : Number.POSITIVE_INFINITY
    : Number(`${digits}e${exponent.replace("~", "-")}`);
  return sign === "~" || sign === "-" ? -size : size;
}

/** `Real.fmt`: `form` is S, F or G, `digits` what it asks for. */
function realFormat(form: string, digits: number, value: number): Result {
  if (digits < (form === "G" ? 1 : 0) || digits > 100) return { raises: "Size" };
  if (!Number.isFinite(value) || form === "G") return realText(value, digits);
  return sml(form === "S" ? value.toExponential(digits) : value.toFixed(digits));
}

const ESCAPES: Record<string, string> = {
  "\x07": "\\a",
  "\b": "\\b",
  "\t": "\\t",
  "\n": "\\n",
  "\v": "\\v",
  "\f": "\\f",
  "\r": "\\r",
  '"': '\\"',
  "\\": "\\\\",
};

function escaped(text: string): string {
  return [...text]
    .map((char) => {
      const code = char.charCodeAt(0);
      if (ESCAPES[char]) return ESCAPES[char];
      if (code < 32) return `\\^${String.fromCharCode(code + 64)}`;
      return code < 127 ? char : `\\${String(code).padStart(3, "0")}`;
    })
    .join("");
}

const CHARACTERS: Record<string, string> = Object.fromEntries(
  Object.entries(ESCAPES).map(([character, written]) => [written.slice(1), character]),
);

/**
 * The first `most` characters that `text` writes as an SML constant does, up to one that no constant
 * can have; undefined if that is at once.
 */
function unescaped(text: string, most: number): string | undefined {
  const one =
    /(?:\\[ \t\n\f\r]+\\)|\\(?:([abtnvfr"\\])|\^([@-_])|(\d{3})|u([\da-fA-F]{4}))|([ -[\]-~])/y;
  let result = "";
  let count = 0;
  while (count < most && one.lastIndex < text.length) {
    const start = one.lastIndex;
    const match = one.exec(text);
    const [, letter, control, decimal, hexadecimal, plain] = match ?? [];
    const code = decimal ? Number(decimal) : hexadecimal ? Number.parseInt(hexadecimal, 16) : 0;
    if (!match || code > 255) return start === 0 ? undefined : result;
    if (letter) result += CHARACTERS[letter];
    else if (control) result += String.fromCharCode(control.charCodeAt(0) - 64);
    else if (decimal || hexadecimal) result += String.fromCharCode(code);
    else if (plain) result += plain;
    // A gap, `\ … \`, stands for no character.
    else continue;
    count++;
  }
  return result;
}

/** The standard input of the run: what it has not read yet, and what to call where a read finds the end. */
let input = { left: "", atEnd: () => {} };

export const giveInput = (left: string, atEnd: () => void) => {
  input = { left, atEnd };
};

/** The next characters of the input. */
function look(count: number): string {
  if (input.left === "") input.atEnd();
  return input.left.slice(0, count);
}

function read(count: number): string {
  const text = look(count);
  input.left = input.left.slice(count);
  return text;
}

/** The next line with its end, which the last one also gets if it has none; nothing at the end. */
function readLine(): string {
  const line = read(input.left.indexOf("\n") + 1 || Infinity);
  return line === "" || line.endsWith("\n") ? line : `${line}\n`;
}

const shift = (by: number, result: () => number) => (by >= 31 ? 0 : result());

/** Each native function: what it takes, what it gives, and itself. */
const NATIVES: Record<string, [Kind[], Kind, (...args: never[]) => Result]> = {
  intText: [
    ["int", "int"],
    "string",
    (n: number, radix: number) => sml(n.toString(radix)).toUpperCase(),
  ],
  isInt: [
    ["string", "int"],
    "bool",
    (s: string, radix: number) => digitsOf(s, radix) !== undefined,
  ],
  int: [["string", "int"], "int", (s: string, radix: number) => asInt(digitsOf(s, radix) ?? 0)],
  bool: [
    ["string"],
    "int",
    (s: string) => (/^\s*true/i.test(s) ? 1 : /^\s*false/i.test(s) ? 0 : -1),
  ],
  isReal: [["string"], "bool", (s: string) => realOf(s) !== undefined],
  real: [["string"], "real", (s: string) => realOf(s) ?? Number.NaN],
  realFormat: [["string", "int", "real"], "string", realFormat],
  round: [["real"], "int", (x: number) => asInt(halfEven(x))],
  floor: [["real"], "int", (x: number) => asInt(Math.floor(x))],
  ceil: [["real"], "int", (x: number) => asInt(Math.ceil(x))],
  trunc: [["real"], "int", (x: number) => asInt(Math.trunc(x))],
  realRound: [["real"], "real", (x: number) => halfEven(x)],
  realTrunc: [["real"], "real", (x: number) => Math.trunc(x)],
  same: [["real", "real"], "bool", (x: number, y: number) => x === y],
  rem: [["real", "real"], "real", (x: number, y: number) => x % y],
  wordText: [
    ["word", "int"],
    "string",
    (w: number, radix: number) => w.toString(radix).toUpperCase(),
  ],
  isWord: [["string"], "bool", (s: string) => WORD.test(s)],
  word: [
    ["string"],
    "word",
    (s: string) => {
      const value = Number.parseInt(WORD.exec(s)?.[1] ?? "0", 16);
      return value > 0x7fffffff ? { raises: "Overflow" } : value;
    },
  ],
  wordOfInt: [["int"], "word", (n: number) => n & 0x7fffffff],
  intOfWord: [["word"], "int", (w: number) => asInt(w)],
  intOfWordX: [["word"], "int", (w: number) => (w << 1) >> 1],
  andb: [["word", "word"], "word", (v: number, w: number) => v & w],
  orb: [["word", "word"], "word", (v: number, w: number) => v | w],
  notb: [["word"], "word", (w: number) => ~w & 0x7fffffff],
  xorb: [["word", "word"], "word", (v: number, w: number) => v ^ w],
  shiftLeft: [
    ["word", "word"],
    "word",
    (w: number, by: number) => shift(by, () => (w << by) & 0x7fffffff),
  ],
  shiftRight: [["word", "word"], "word", (w: number, by: number) => shift(by, () => w >>> by)],
  shiftRightX: [
    ["word", "word"],
    "word",
    (w: number, by: number) => (((w << 1) >> 1) >> Math.min(by, 31)) & 0x7fffffff,
  ],
  escaped: [["string"], "string", escaped],
  isConstant: [["string"], "bool", (s: string) => unescaped(s, Infinity) !== undefined],
  constant: [["string"], "string", (s: string) => unescaped(s, Infinity) ?? ""],
  character: [["string"], "string", (s: string) => unescaped(s, 1) ?? ""],
  look: [["int"], "string", look],
  read: [["int"], "string", read],
  readAll: [[], "string", () => read(Infinity)],
  readLine: [[], "string", readLine],
};

const CODE = `
structure StringCvt = struct
  datatype radix = BIN | OCT | DEC | HEX
  datatype realfmt = SCI of int option | FIX of int option | GEN of int option | EXACT
  fun parts (SCI n) = ("S", getOpt (n, 6))
    | parts (FIX n) = ("F", getOpt (n, 6))
    | parts (GEN n) = ("G", getOpt (n, 12))
    | parts EXACT = ("G", 17)
  fun fill (c, n) = if n <= 0 then "" else str c ^ fill (c, n - 1)
  fun padLeft c n s = fill (c, n - size s) ^ s
  fun padRight c n s = s ^ fill (c, n - size s)
end;

structure Bool = struct
  val not = not
  fun toString true = "true" | toString false = "false"
  val fromString =
    let val read = Native.bool
    in fn s => case read s of 1 => SOME true | 0 => SOME false | _ => NONE end
end;

structure Int = struct
  open Int
  val precision = SOME 31
  val abs : int -> int = abs
  fun quot (a : int, b) =
    let val q = a div b in if q < 0 andalso a mod b <> 0 then q + 1 else q end
  fun rem (a : int, b) =
    let val r = a mod b in if r <> 0 andalso (a < 0) <> (b < 0) then r - b else r end
  fun sign (n : int) = if n < 0 then ~1 else if n > 0 then 1 else 0
  fun sameSign (a, b) = sign a = sign b
  fun toInt (n : int) = n
  fun fromInt (n : int) = n
  val fmt =
    let val text = Native.intText
    in fn radix => fn n => text (n, case radix of
         StringCvt.BIN => 2 | StringCvt.OCT => 8 | StringCvt.DEC => 10 | StringCvt.HEX => 16) end
  val fromString =
    let val ok = Native.isInt val read = Native.int
    in fn s => if ok (s, 10) then SOME (read (s, 10)) else NONE end
  val op ~ : int -> int = op ~
  val op div : int * int -> int = op div
  val op mod : int * int -> int = op mod
  val op + : int * int -> int = op +
  val op - : int * int -> int = op -
  val op * : int * int -> int = op *
  val op < : int * int -> bool = op <
  val op <= : int * int -> bool = op <=
  val op > : int * int -> bool = op >
  val op >= : int * int -> bool = op >=
end;

structure Word = struct
  val wordSize = 31
  val fromInt = Native.wordOfInt
  val toInt = Native.intOfWord
  val toIntX = Native.intOfWordX
  val andb = Native.andb
  val orb = Native.orb
  val xorb = Native.xorb
  val notb = Native.notb
  val op << = Native.shiftLeft
  val op >> = Native.shiftRight
  val op ~>> = Native.shiftRightX
  val toString = let val text = Native.wordText in fn w => text (w, 16) end
  val fmt =
    let val text = Native.wordText
    in fn radix => fn w => text (w, case radix of
         StringCvt.BIN => 2 | StringCvt.OCT => 8 | StringCvt.DEC => 10 | StringCvt.HEX => 16) end
  val fromString =
    let val ok = Native.isWord val read = Native.word
    in fn s => if ok s then SOME (read s) else NONE end
  fun compare (a : word, b) = if a < b then LESS else if a > b then GREATER else EQUAL
  fun min (a : word, b) = if a < b then a else b
  fun max (a : word, b) = if a > b then a else b
  val op div : word * word -> word = op div
  val op mod : word * word -> word = op mod
  val op + : word * word -> word = op +
  val op - : word * word -> word = op -
  val op * : word * word -> word = op *
  val op < : word * word -> bool = op <
  val op <= : word * word -> bool = op <=
  val op > : word * word -> bool = op >
  val op >= : word * word -> bool = op >=
end;

structure Real = struct
  open Real
  exception Unordered
  val radix = 2
  val precision = 53
  val posInf = 1.0 / 0.0
  val negInf = ~1.0 / 0.0
  val maxFinite = 1.7976931348623157E308
  val minPos = 4.9406564584124654E~324
  val minNormalPos = 2.2250738585072014E~308
  val abs : real -> real = abs
  val op == = Native.same
  val op != = let val same = Native.same in fn p => not (same p) end
  fun isNan (x : real) = not (x <= x)
  fun isFinite (x : real) = x - x <= 0.0
  fun sign (x : real) = if x < 0.0 then ~1 else if x > 0.0 then 1 else if isNan x then raise Domain else 0
  fun signBit (x : real) = x < 0.0 orelse 1.0 / x < 0.0
  fun sameSign (x, y) = signBit x = signBit y
  fun copySign (x, y) = if sameSign (x, y) then x else ~x
  fun compare (x, y : real) =
    if x < y then LESS else if x > y then GREATER else if x <= y then EQUAL else raise Unordered
  fun min (x, y : real) = if isNan x then y else if x > y then y else x
  fun max (x, y : real) = if isNan x then y else if x < y then y else x
  val rem = Native.rem
  val round = Native.round
  val floor = Native.floor
  val ceil = Native.ceil
  val trunc = Native.trunc
  val realRound = Native.realRound
  val realTrunc = Native.realTrunc
  fun realFloor x = let val t = realTrunc x in if t > x then t - 1.0 else t end
  fun realCeil x = ~(realFloor (~x))
  val fmt =
    let val text = Native.realFormat val parts = StringCvt.parts
    in fn form => let val (kind, digits) = parts form in fn x => text (kind, digits, x) end end
  val fromString =
    let val ok = Native.isReal val read = Native.real
    in fn s => if ok s then SOME (read s) else NONE end
  val op ~ : real -> real = op ~
  val op + : real * real -> real = op +
  val op - : real * real -> real = op -
  val op * : real * real -> real = op *
  val op / : real * real -> real = op /
  val op < : real * real -> bool = op <
  val op <= : real * real -> bool = op <=
  val op > : real * real -> bool = op >
  val op >= : real * real -> bool = op >=
end;
val ceil = Real.ceil;
val floor = Real.floor;
val round = Real.round;
val trunc = Real.trunc;

structure Char = struct
  open Char
  val toString = let val text = Native.escaped in fn c => text (str c) end
  val fromString =
    let val read = Native.character
    in fn s => case explode (read s) of c :: _ => SOME c | [] => NONE end
end;

structure String = struct
  open String
  val toString = Native.escaped
  val fromString =
    let val ok = Native.isConstant val read = Native.constant
    in fn s => if ok s then SOME (read s) else NONE end
end;

structure ListPair = struct
  exception UnequalLengths
  fun zip (a :: s, b :: t) = (a, b) :: zip (s, t) | zip _ = []
  fun zipEq (a :: s, b :: t) = (a, b) :: zipEq (s, t)
    | zipEq ([], []) = []
    | zipEq _ = raise UnequalLengths
  fun unzip [] = ([], [])
    | unzip ((a, b) :: rest) = let val (s, t) = unzip rest in (a :: s, b :: t) end
  fun app f (a :: s, b :: t) = (f (a, b); app f (s, t)) | app _ _ = ()
  fun appEq f (a :: s, b :: t) = (f (a, b); appEq f (s, t))
    | appEq _ ([], []) = ()
    | appEq _ _ = raise UnequalLengths
  fun map f (a :: s, b :: t) = f (a, b) :: map f (s, t) | map _ _ = []
  fun mapEq f (a :: s, b :: t) = f (a, b) :: mapEq f (s, t)
    | mapEq _ ([], []) = []
    | mapEq _ _ = raise UnequalLengths
  fun foldl f z (a :: s, b :: t) = foldl f (f (a, b, z)) (s, t) | foldl _ z _ = z
  fun foldlEq f z (a :: s, b :: t) = foldlEq f (f (a, b, z)) (s, t)
    | foldlEq _ z ([], []) = z
    | foldlEq _ _ _ = raise UnequalLengths
  fun foldr f z (a :: s, b :: t) = f (a, b, foldr f z (s, t)) | foldr _ z _ = z
  fun foldrEq f z (a :: s, b :: t) = f (a, b, foldrEq f z (s, t))
    | foldrEq _ z ([], []) = z
    | foldrEq _ _ _ = raise UnequalLengths
  fun all p (a :: s, b :: t) = p (a, b) andalso all p (s, t) | all _ _ = true
  fun allEq p (a :: s, b :: t) = p (a, b) andalso allEq p (s, t)
    | allEq _ ([], []) = true
    | allEq _ _ = false
  fun exists p (a :: s, b :: t) = p (a, b) orelse exists p (s, t) | exists _ _ = false
end;

structure TextIO :> sig
  type outstream
  type instream
  val stdOut : outstream
  val stdErr : outstream
  val stdIn : instream
  val print : string -> unit
  val output : outstream * string -> unit
  val output1 : outstream * char -> unit
  val outputSubstr : outstream * string -> unit
  val flushOut : outstream -> unit
  val inputLine : instream -> string option
  val inputAll : instream -> string
  val input : instream -> string
  val input1 : instream -> char option
  val inputN : instream * int -> string
  val lookahead : instream -> char option
  val endOfStream : instream -> bool
end = struct
  datatype outstream = OUT | ERR
  datatype instream = IN
  val stdOut = OUT
  val stdErr = ERR
  val stdIn = IN
  val print : string -> unit = print
  val output =
    let val printErr = Native.printErr
    in fn (OUT, s) => print s | (ERR, s) => printErr s end
  fun output1 (stream, c) = output (stream, str c)
  val outputSubstr = output
  fun flushOut (_ : outstream) = ()
  local
    val look = Native.look
    val read = Native.read
    val readAll = Native.readAll
    val readLine = Native.readLine
    fun first s = if s = "" then NONE else SOME (String.sub (s, 0))
  in
    fun inputLine IN = case readLine () of "" => NONE | line => SOME line
    fun inputAll IN = readAll ()
    val input = inputAll
    fun input1 IN = first (read 1)
    fun inputN (IN, n) = if n < 0 then raise Size else read n
    fun lookahead IN = first (look 1)
    fun endOfStream IN = look 1 = ""
  end
end;
`;

/** The state with SOSML's own library and what this file adds. */
export function firstState(I: Interpreter, options: Options): State {
  const { BoolValue, Integer, PredefinedFunction, Real, RecordValue, StringValue, Word } = I.Values;
  const { CustomType, FunctionType, TupleType } = I.Types;
  const first = I.getFirstState(undefined, options);
  const state = first.getNestedState();

  const make = (kind: Kind, raw: Raw): Value => {
    if (kind === "bool") return new BoolValue(raw as boolean);
    if (kind === "string") return new StringValue(raw as string);
    return new (kind === "int" ? Integer : kind === "word" ? Word : Real)(raw as number);
  };
  /** The parts of a tuple of `count`, or the one value. */
  const parts = (value: Value, count: number): Raw[] =>
    (count === 1
      ? [value]
      : Array.from({ length: count }, (_, i) =>
          (value as InstanceType<typeof RecordValue>).getValue(`${i + 1}`),
        )
    ).map((part) => (part as unknown as { value: Raw }).value);

  const raise = (exception: string): ReturnType<PredefinedFunction["apply"]> => {
    const raised = first.getDynamicValue(exception)?.[0] as unknown as { construct(): Value };
    return [raised.construct(), true, []];
  };

  const dynamic = new I.DynamicBasis({}, {}, {}, {}, {});
  const fixed = new I.StaticBasis({}, {}, {}, {}, {});
  const type = (kinds: Kind[]): Type =>
    kinds.length === 1
      ? new CustomType(kinds[0] ?? "")
      : new TupleType(kinds.map((kind) => new CustomType(kind))).simplify();
  for (const [name, [takes, gives, run]] of Object.entries(NATIVES)) {
    const native = new PredefinedFunction(name, (argument) => {
      const result = run(...(parts(argument, takes.length) as never[]));
      return typeof result === "object" ? raise(result.raises) : [make(gives, result), false, []];
    });
    dynamic.setValue(name, native, 0);
    fixed.setValue(name, new FunctionType(type(takes), type([gives])), 0);
  }
  const printErr = new PredefinedFunction("printErr", (argument) => [
    new RecordValue(),
    false,
    [{ type: STDERR, message: parts(argument, 1)[0] as string }],
  ]);
  dynamic.setValue("printErr", printErr, 0);
  fixed.setValue("printErr", new FunctionType(type(["string"]), new TupleType([]).simplify()), 0);
  // The one quotient that is no int. SOSML checks the other operators.
  const quotient = first.getDynamicValue("div")?.[0] as InstanceType<typeof PredefinedFunction>;
  const divided = quotient.apply;
  quotient.apply = (argument) => {
    const result = divided(argument);
    const [value] = result;
    return value instanceof Integer && value.value > MAX_INT ? raise("Overflow") : result;
  };
  // Division by zero is a number, by the Basis library; SOSML raises Div.
  const divide = first.getDynamicValue("/")?.[0] as InstanceType<typeof PredefinedFunction>;
  divide.apply = (argument) => {
    const [x, y] = parts(argument, 2) as number[];
    return [new Real((x ?? 0) / (y ?? 0)), false, []];
  };
  state.setDynamicStructure("Native", dynamic);
  state.setStaticStructure("Native", fixed);
  const whole = I.interpret(CODE, state, options);
  if (whole.evaluationErrored) throw new Error(`basis.ts: ${whole.error}`);
  delete state.dynamicBasis.structureEnvironment["Native"];
  delete state.staticBasis.structureEnvironment["Native"];
  return whole.state;
}
