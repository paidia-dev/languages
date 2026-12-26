/**
 * A page's tests in the assembly languages and LLVM IR (docs/plan.md L92): what a program leaves, a line for each
 * thing. The program runs to its end first.
 *
 *   a0 = 3628800                a register: decimal, 0x…, 0b…, 'c', or a number with a point
 *   total = 6                   the memory at a label
 *   table = 1, 2, 3             several numbers there, one after the other
 *   table:2 = 1, 2, 3           each of 2 bytes, where the room up to the next label does not say it
 *   greeting = "Hello"          the text there, up to its byte 0
 *   output = "3628800\n"        what the program printed; blank space at the end does not count
 *   exit = 0                    its exit status
 *
 * `#` begins a comment, and the comment behind a line is the test's name. Pure; each worker gives the state of
 * its own machine.
 */
import type { Diagnostic, Item } from "@paidia/protocol";
import { Checks, type Verdict, type Why } from "./checks.ts";

/** What the page's tests are called. */
export const TESTS = "tests.txt";

/** What a program left. */
export interface State {
  output: string;
  exit: number;
  /** What a line may name besides `output` and `exit`; "register or label" if missing. */
  names?: string;
  /** A register's bits and how many it has; `real` where it holds a number of floating point. */
  register(name: string): { bits: bigint; width: number; real?: boolean } | undefined;
  /** Where a label is, and the bytes from there up to the next one, if that is known. */
  label(name: string): { address: number; room: number | undefined } | undefined;
  /** The memory from an address on: fewer bytes where the program has no more. */
  read(address: number, size: number): Uint8Array;
}

type Value = { whole: bigint; hex: boolean } | { real: number; places: number | undefined };

interface Line {
  /** What the verdict is called. */
  name: string;
  of: string;
  /** The bytes of each value, if the line says them. */
  size: number | undefined;
  values: Value[] | string;
  /** The right side as it is written. */
  written: string;
}

const LINE =
  /^([^\s:=]+)\s*(?::\s*([1248]))?\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)'|[^#"']+?)\s*(?:#\s*(.*))?$/;
const LIST = /\s*,\s*/;
const WHOLE = /^([-+]?)(0x[\da-f]+|0b[01]+|\d+)$/i;
const REAL = /^[-+]?(?:\d+\.(\d*)|\.(\d+)|\d+(?=e))(e[-+]?\d+)?$/i;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0" };

/** The characters between the quotes. */
const unquoted = (text: string) =>
  text.slice(1, -1).replace(/\\(.)/gs, (_, c: string) => ESCAPES[c] ?? c);

function read(text: string): Value | undefined {
  if (text.startsWith("'"))
    return { whole: BigInt(unquoted(text).codePointAt(0) ?? 0), hex: false };
  const [, sign, digits] = WHOLE.exec(text) ?? [];
  if (digits !== undefined) {
    const whole = BigInt(digits.toLowerCase());
    return { whole: sign === "-" ? -whole : whole, hex: /^0[xb]/i.test(digits) };
  }
  const real = REAL.exec(text);
  if (!real) return undefined;
  // 1e-3 is compared as it is, 0.33 to two places.
  return { real: Number(text), places: real[3] ? undefined : (real[1] ?? real[2] ?? "").length };
}

/** The lines of a page's tests, or what is wrong with them. */
export function parse(tests: string): Line[] | { wrong: string } {
  const lines: Line[] = [];
  for (const [at, text] of tests.split("\n").entries()) {
    const line = text.trim();
    if (line === "" || line.startsWith("#")) continue;
    const [, of = "", size, written = "", comment] = LINE.exec(line) ?? [];
    const values = written.startsWith('"')
      ? unquoted(written)
      : written.split(LIST).flatMap((value) => read(value) ?? []);
    const isWhole = typeof values === "string" || values.length === written.split(LIST).length;
    if (of === "" || !isWhole)
      return { wrong: `line ${at + 1}: a test is a line such as \`a0 = 6\` or \`output = "6"\`` };
    const code = comment === undefined ? line : line.slice(0, line.length - comment.length);
    const name = comment || code.replace(/\s*#\s*$/, "");
    lines.push({ name, of, size: size === undefined ? undefined : Number(size), values, written });
  }
  return lines;
}

const view = new DataView(new ArrayBuffer(8));

/** The number of floating point in the low `size` bytes. */
function realOf(bits: bigint, size: number): number {
  view.setBigUint64(0, bits);
  return size === 4 ? view.getFloat32(4) : view.getFloat64(0);
}

/** The most of an output that a verdict quotes. */
const MOST_QUOTED = 1000;

const cut = (text: string) => (text.length > MOST_QUOTED ? `${text.slice(0, MOST_QUOTED)}…` : text);

/** Whether `bits`, of `size` bytes, are what is expected, and how to write them beside it. */
function compare(value: Value, bits: bigint, size: number, isReal: boolean) {
  if ("real" in value || isReal) {
    const got = realOf(bits, size);
    const wanted = "real" in value ? value.real : Number(value.whole);
    const places = "real" in value ? value.places : undefined;
    const near = size === 4 ? Math.fround(wanted) : wanted;
    const ok =
      got === near ||
      (places !== undefined && places > 0 && Number(got.toFixed(places)) === wanted);
    return { ok, got: String(size === 4 ? Number(got.toPrecision(7)) : got) };
  }
  const width = 8 * size;
  const { whole, hex } = value;
  const got =
    whole >= 1n << BigInt(width - 1) || hex
      ? BigInt.asUintN(width, bits)
      : BigInt.asIntN(width, bits);
  const fits = whole >= -(1n << BigInt(width - 1)) && whole < 1n << BigInt(width);
  return {
    ok: fits && BigInt.asUintN(width, whole) === BigInt.asUintN(width, bits),
    got: hex ? `0x${got.toString(16)}` : String(got),
  };
}

/** The bits of `size` bytes, the lowest first. */
const bitsOf = (bytes: Uint8Array) =>
  bytes.reduceRight((all, byte) => (all << 8n) | BigInt(byte), 0n);

const POINT = "A number with a point has 4 or 8 bytes.";

/** The bytes that a number may have. */
const SIZES = [1, 2, 4, 8];

/** The bytes of each of `count` values that fill `room`. */
const each = (room: number | undefined, count: number) =>
  SIZES.find((size) => size * count === room);

/** Why a line does not hold; nothing if it does. Where only its guess of a size is wrong, it says so. */
function failure(line: Line, state: State): Why | undefined {
  const why = compared(line, state);
  if (why?.got === undefined || !guesses(line, state)) return why;
  const size = SIZES.find((size) => compared({ ...line, size }, state) === undefined);
  return size === undefined
    ? why
    : {
        message: `If a number here has ${size} byte${size === 1 ? "" : "s"}, write \`${line.of}:${size} = ${line.written}\`, which holds`,
        ...why,
      };
}

/** Whether a line leaves open how many bytes a number has: a register of whole numbers says it. */
function guesses({ of, size }: Line, state: State): boolean {
  if (size !== undefined || of === "output" || of === "exit") return false;
  return state.register(of)?.real ?? state.label(of) !== undefined;
}

function compared({ of, size, values, written }: Line, state: State): Why | undefined {
  if (of === "output") {
    if (typeof values !== "string")
      return { message: 'What a program prints is a text: `output = "6"`.' };
    return state.output.trimEnd() === values.trimEnd()
      ? undefined
      : { expected: written, got: JSON.stringify(cut(state.output)) };
  }
  if (of === "exit") {
    const [value] = values;
    return typeof value === "object" && "whole" in value && value.whole === BigInt(state.exit)
      ? undefined
      : { expected: written, got: String(state.exit) };
  }
  const register = state.register(of);
  if (register) {
    const [value, ...more] = values;
    if (typeof value !== "object" || more.length > 0)
      return { message: `\`${of}\` holds one number.` };
    if ("real" in value && !register.real)
      return { message: `\`${of}\` holds a whole number: write it without a point.` };
    const wide = size ?? register.width / 8;
    if (wide < 4 && register.real) return { message: POINT };
    const { ok, got } = compare(value, register.bits, wide, register.real ?? false);
    return ok ? undefined : { expected: written, got };
  }
  const place = state.label(of);
  if (!place)
    return { message: `The program has no ${state.names ?? "register or label"} \`${of}\`.` };
  if (typeof values === "string") {
    const bytes = state.read(place.address, Math.min(place.room ?? 4096, 4096));
    const end = bytes.indexOf(0);
    const got = new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
    return got === values ? undefined : { expected: written, got: JSON.stringify(got) };
  }
  const wide = size ?? each(place.room, values.length);
  if (wide === undefined)
    return {
      message: `Say how many bytes each number at \`${of}\` has: \`${of}:4 = ${written}\`.`,
    };
  if (wide < 4 && values.some((value) => "real" in value)) return { message: POINT };
  const bytes = state.read(place.address, wide * values.length);
  if (bytes.length < wide * values.length) return { message: `The memory ends within \`${of}\`.` };
  const found = values.map((value, at) =>
    compare(value, bitsOf(bytes.subarray(at * wide, (at + 1) * wide)), wide, false),
  );
  return found.every(({ ok }) => ok)
    ? undefined
    : { expected: written, got: found.map(({ got }) => got).join(", ") };
}

/** Adds the verdict of each line on what a program left, and gives the status of the check. */
export function judge(lines: readonly Line[], state: State, checks: Checks): "ok" | "error" {
  for (const line of lines) {
    const why = failure(line, state);
    const verdict: Verdict = { name: line.name, ok: why === undefined, ...why };
    checks.add(verdict);
  }
  return checks.close(TESTS);
}

/** The answer of a run: a program that ended by itself has a state, any other only what is said of it. */
interface Ran {
  items: Item[];
  state?: State;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const COLOUR = /\x1b\[[\d;]*m/g;
const isDiagnostics = ({ kind }: Item) => kind.includes("diagnostics");
const isError = ({ data }: Item) =>
  (data as Diagnostic[]).some(({ severity = 1 }) => severity === 1);
/** As a verdict's message, which is plain text. */
const wordsOf = ({ data }: Item) =>
  ((data as { text?: string } | undefined)?.text ?? "").replaceAll(COLOUR, "");

/**
 * The output `check` of a language whose tests are such lines: `run` runs the program, without input. One that does
 * not assemble or that a fault ends has no verdict but its diagnostic. Where no error has one, as when the time is
 * over, what is said of the end (the text with the `id` "end", else all) is the failure of the first test, and the
 * others do not run. A warning stands beside it as a diagnostic.
 */
export async function check(
  context: { tests?: string | undefined } & ConstructorParameters<typeof Checks>[0],
  run: () => Promise<Ran>,
): Promise<{ status: "ok" | "error"; items: Item[] }> {
  if (context.tests === undefined) return { status: "ok", items: [] };
  const checks = new Checks(context);
  const lines = parse(context.tests);
  if ("wrong" in lines) {
    checks.add({ name: TESTS, ok: false, message: lines.wrong });
    return { status: "error", items: [] };
  }
  const [first] = lines;
  if (!first) return { status: checks.close(TESTS), items: [] };
  const { items, state } = await run();
  if (state) return { status: judge(lines, state, checks), items: [] };
  const found = items.filter(isDiagnostics);
  if (!found.some(isError)) {
    const last = items.filter(({ id }) => id === "end");
    const words = (last.length > 0 ? last : items.filter((item) => !isDiagnostics(item))).map(
      wordsOf,
    );
    checks.add({ name: first.name, ok: false, message: words.join("").trim() });
  }
  return { status: "error", items: found };
}

/** What a program at `address` has up to the next of `places`, or to `end`. */
export const roomAt = (address: number, places: Iterable<number>, end: number): number =>
  Math.min(end, ...[...places].filter((place) => place > address)) - address;
