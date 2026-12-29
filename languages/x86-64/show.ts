/**
 * What the outputs show of a program (program.ts) and of the machine that ran it
 * (machine.ts): the registers and flags, the memory it wrote, and its machine
 * code beside the source.
 */
import type { Item, Range } from "@paidia/protocol";
import { labelAt } from "./faults.ts";
import { STARTUP } from "./link.ts";
import { GENERAL, type Machine } from "./machine.ts";
import type { Program, Syntax } from "./program.ts";
import { definitions, mask } from "./scan.ts";

type Cell = string | number | boolean | null;

const MAX_ROWS = 256;
/** The most lines of the listing. */
const MAX_LINES = 4096;
/** The bytes of data in one line of it, and those of an instruction before its next line. */
const ROW = 8;
/** The most characters of a string in one row of the memory. */
const MAX_TEXT = 16;

const table = (columns: string[], rows: Cell[][]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns, rows },
});
const text = (value: string): Item => ({ kind: "text/plain", data: value });

/** Said where the hidden lines before the reader's code are a part of what ran. */
const SETUP = "The page's setup is a part of this program: what it did is shown too.";

const hex = (value: bigint | number, digits = 1) => `0x${value.toString(16).padStart(digits, "0")}`;
const byte = (value: number) => value.toString(16).padStart(2, "0");

/** A number if JSON carries it whole, else its digits. */
const whole = (value: bigint): Cell =>
  Number.isSafeInteger(Number(value)) ? Number(value) : String(value);

/** A number of floating point: JSON has no infinity, no -0 and none that is not a number. */
const real = (value: number): Cell =>
  Number.isFinite(value) && !Object.is(value, -0)
    ? value
    : Object.is(value, -0)
      ? "-0"
      : String(value);

/** The names of each general register: all of it, and its parts. */
export const NAMES: string[][] = GENERAL.map((name, i) => {
  if (i >= 8) return [name, `${name}d`, `${name}w`, `${name}b`];
  const short = name.slice(1);
  const low = /x$/.test(short) ? [`${short[0]}l`, `${short[0]}h`] : [`${short}l`];
  return [name, `e${short}`, short, ...low];
});

/** The flags a program can see, by their bit. */
export const FLAGS: [name: string, bit: number][] = [
  ["CF", 0],
  ["PF", 2],
  ["AF", 4],
  ["ZF", 6],
  ["SF", 7],
  ["OF", 11],
  ["DF", 10],
];

/** The registers the program names or changed, then the flags and the counters. */
export function registers(
  machine: Machine,
  source: string,
  syntax: Syntax,
  setup: boolean,
): Item[] {
  const words = new Set(
    mask(source, syntax)
      .toLowerCase()
      .match(/[a-z][a-z\d]*/g) ?? [],
  );
  const { general, flags, vectors, stack, ip } = machine.registers();
  const rows = GENERAL.flatMap((name, i): Cell[][] => {
    const value = general[i] ?? 0n;
    const named = NAMES[i]?.some((n) => words.has(n));
    // The stack pointer is never 0, and of no interest where it is as it was.
    if (!named && (name === "rsp" ? value === machine.top : value === 0n)) return [];
    return [[name, hex(value), whole(BigInt.asIntN(64, value))]];
  });
  const items = [
    ...(rows.length > 0 ? [table(["Register", "Hexadecimal", "Signed"], rows)] : []),
    table(
      [...FLAGS.map(([name]) => name), "rip", "Instructions"],
      [[...FLAGS.map(([, bit]) => (flags >> bit) & 1), hex(ip), machine.count]],
    ),
  ];

  const used = vectors.flatMap((bytes, i): Cell[][] => {
    const wide = words.has(`ymm${i}`) || bytes.subarray(16).some((b) => b !== 0);
    if (!wide && !words.has(`xmm${i}`) && bytes.every((b) => b === 0)) return [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, wide ? 32 : 16);
    const numbers = (size: 4 | 8) =>
      Array.from({ length: view.byteLength / size }, (_, k) =>
        real(size === 8 ? view.getFloat64(8 * k, true) : view.getFloat32(4 * k, true)),
      ).join(" ");
    return [
      [
        `${wide ? "ymm" : "xmm"}${i}`,
        // As a number is written: its highest byte first.
        [...bytes.subarray(0, view.byteLength)]
          .reverse()
          .map(byte)
          .join("")
          .replace(/(?=(?:.{16})+$)(?!^)/g, " "),
        numbers(8),
        numbers(4),
      ],
    ];
  });
  if (used.length > 0)
    items.push(table(["Register", "Hexadecimal", "As doubles", "As floats"], used));
  if (stack.length > 0)
    items.push(
      table(
        ["Register", "Value"],
        stack.map((value, i) => [`st${i}`, real(value)]),
      ),
    );
  if (setup) items.push(text(SETUP));
  return items;
}

/**
 * The double in eight bytes, or in the ten of a number of 80 bits, if they look like one: not so
 * large or small as an address or a count would be.
 */
function double(bytes: Uint8Array): Cell {
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let value = view.getFloat64(0, true);
  if (bytes.length === 10) {
    const high = view.getUint16(8, true);
    const digits = Number(view.getBigUint64(0, true)) / 2 ** 63;
    value = (high >> 15 ? -digits : digits) * 2 ** ((high & 0x7fff) - 0x3fff);
  }
  return Math.abs(value) > 1e-9 && Math.abs(value) < 1e15 ? value : null;
}

/** What the program wrote, by address. */
export function memory(machine: Machine, program: Program, setup: boolean): Item[] {
  const rows: Cell[][] = [];
  const written = machine.written();
  let more = 0;
  let next = 0;
  const label = (at: number) =>
    labelAt(program, at) ?? (BigInt(at) < machine.top && at > 2 ** 46 ? "stack" : "");
  for (let i = 0; i < written.length; i++) {
    const { address, size } = written[i] ?? { address: 0, size: 1 };
    // Its bytes stand in the row before: a smaller write came after a larger one, or before it.
    if (address < next) continue;
    if (rows.length === MAX_ROWS) {
      more++;
      continue;
    }
    // Neighbouring bytes of text are one row.
    if (size === 1) {
      let count = 1;
      while (
        count < MAX_TEXT &&
        written[i + count]?.address === address + count &&
        written[i + count]?.size === 1
      )
        count++;
      const bytes = [...machine.read(address, count)];
      const end = bytes.findIndex((b) => !(b >= 32 && b < 127) && b !== 10 && b !== 0);
      const characters = bytes.slice(0, end < 0 ? bytes.length : end);
      if (characters.length > 1 && characters.some((b) => b >= 32)) {
        rows.push([
          hex(address),
          label(address),
          characters.map(byte).join(" "),
          JSON.stringify(String.fromCharCode(...characters)).replaceAll("\\u0000", "\\0"),
          null,
        ]);
        next = address + characters.length;
        continue;
      }
    }
    // A number of 80 bits is one row, and no whole number.
    const width = size === 10 ? size : Math.min(size, 8);
    const bytes = machine.read(address, width);
    const value = bytes.reduceRight((all, b) => (all << 8n) | BigInt(b), 0n);
    rows.push([
      hex(address),
      label(address),
      hex(value, 2 * width),
      width === 10 ? null : whole(BigInt.asIntN(8 * width, value)),
      double(bytes),
    ]);
    next = address + width;
    // A vector's place is as many rows as it has eight bytes.
    if (size > width) written.splice(i + 1, 0, { address: next, size: size - 8 });
  }
  const columns = ["Address", "Label", "Hexadecimal", "Value", "As a double"];
  const doubles = rows.some((row) => row[4] !== null);
  return [
    rows.length > 0
      ? table(
          doubles ? columns : columns.slice(0, 4),
          doubles ? rows : rows.map((row) => row.slice(0, 4)),
        )
      : text("No write to the memory was seen."),
    ...(more > 0 ? [text(`and ${more} more places`)] : []),
    ...(machine.unkept
      ? [
          text(
            "The program wrote to more than 1,024 pages of memory: the table is about the first 1,024.",
          ),
        ]
      : []),
    ...(setup ? [text(SETUP)] : []),
  ];
}

interface Row {
  left: string;
  right: string;
  /** The text it comes from. */
  to?: Range;
}

/**
 * Tells the lines of the page's setup, which come before `firstLine`. Those in a macro are not
 * among them: what a macro makes belongs to the text that uses it.
 */
function setupLines(sources: string[], firstLine: number): Set<number> {
  const lines = new Set<number>();
  let depth = 0;
  sources.slice(0, firstLine).forEach((line, i) => {
    if (/^\s*(%i?r?macro|\.macro)\b/i.test(line)) depth++;
    else if (/^\s*(%endm(acro)?|\.endm)\b/i.test(line)) depth--;
    else if (depth === 0) lines.add(i);
  });
  return lines;
}

/** Takes the setup's lines from the section whose name is at `heading`, and says if there were any. */
function dropSetup(rows: Row[], heading: number, setup: Set<number>): boolean {
  let last = rows.findLastIndex(({ to }, i) => i > heading && to && setup.has(to.start.line));
  if (last < 0) return false;
  // The bytes after a label of the setup, up to what has a place in the text again.
  while (last + 1 < rows.length && !rows[last + 1]?.to) last++;
  const from = last + 1 < rows.length ? heading + 1 : heading;
  rows.splice(from, last + 1 - from);
  return true;
}

/**
 * The assembled program: each instruction as its address, its bytes and the
 * statement it comes from; data as its bytes and, where they are text, that.
 * The lines before `firstLine` are the page's own, and what they made is left out.
 */
export function listing(
  program: Program,
  source: string,
  syntax: Syntax,
  firstLine: number,
): Item[] {
  const { file, code, gaps, labels } = program;
  const sources = source.split("\n");
  const written = new Map(
    definitions(source, syntax)
      .filter((d) => d.kind === "label")
      .map((d) => [d.name, d]),
  );
  const starts = [...code.keys(), ...(gaps?.keys() ?? [])].sort((a, b) => a - b);
  const lines: Row[] = [];
  const setup = setupLines(sources, firstLine);
  let dropped = false;
  let label = 0;
  let instruction = 0;
  for (const { name, start, size, at: offset } of program.sections) {
    if (lines.length >= MAX_LINES) break;
    const end = start + size;
    const heading = lines.length;
    lines.push({ left: name, right: "" });
    if (name === STARTUP) {
      const address = start.toString(16).padStart(8, "0");
      lines.push({
        left: `${address}  ${size} bytes`,
        right: "calls main, and exits with what it returns",
      });
      continue;
    }
    let shown: Range | undefined;
    for (let at = start; at < end && lines.length < MAX_LINES; ) {
      while ((labels[label]?.[1] ?? end) < at) label++;
      for (; labels[label]?.[1] === at; label++) {
        const own = written.get(labels[label]?.[0] ?? "");
        const place = own && { line: own.line, character: own.character };
        lines.push({
          left: `${labels[label]?.[0]}:`,
          right: "",
          ...(own && place
            ? {
                to: {
                  start: place,
                  end: { ...place, character: place.character + own.name.length },
                },
              }
            : {}),
        });
      }
      const address = at.toString(16).padStart(8, "0");
      while ((starts[instruction] ?? end) < at) instruction++;
      const to = code.get(at);
      const known = starts[instruction] === at;
      const following = starts[known ? instruction + 1 : instruction] ?? end;
      let stop = Math.min(end, labels[label]?.[1] ?? end, following);
      if (offset === undefined) {
        lines.push({ left: `${address}  ${stop - at} bytes of 0`, right: "" });
        at = stop;
        continue;
      }
      const bytes = file.subarray(offset + at - start, offset + stop - start);
      if (to) {
        // Without the bytes that align what comes next.
        const statement = (sources[to.start.line] ?? "").slice(
          to.start.character,
          to.end.character,
        );
        for (let from = 0; from < bytes.length && lines.length < MAX_LINES; from += ROW)
          lines.push({
            left: `${from === 0 ? address : " ".repeat(8)}  ${[...bytes.subarray(from, from + ROW)].map(byte).join(" ")}`,
            // A macro's statement stands once beside all it made.
            right: from > 0 || to === shown ? "" : statement,
            to,
          });
        shown = to;
        at = stop;
        continue;
      }
      if (gaps?.get(at) === "align") {
        lines.push({
          left: `${address}  ${[...bytes].map(byte).join(" ")}`,
          right: "aligns the next",
        });
        at = stop;
        continue;
      }
      // Data, up to the next label or instruction.
      const first = bytes.findIndex((b) => b !== 0);
      const zeros = first < 0 ? bytes.length : first;
      if (zeros > ROW) {
        const count = first < 0 ? zeros : zeros - (zeros % ROW);
        lines.push({ left: `${address}  ${count} bytes of 0`, right: "" });
        at += count;
        continue;
      }
      stop = Math.min(at + ROW, stop);
      const part = [...bytes.subarray(0, stop - at)];
      lines.push({
        left: `${address}  ${part.map(byte).join(" ")}`,
        right: part.some((b) => b >= 32 && b < 127)
          ? part.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("")
          : "",
      });
      at = stop;
    }
    if (dropSetup(lines, heading, setup)) dropped = true;
  }
  const note = dropped ? [text("What the page's setup made is not listed.")] : [];
  if (lines.length === 0) return note;
  if (lines.length >= MAX_LINES) lines.push({ left: "…", right: "" });
  const width = Math.max(...lines.map(({ left, right }) => (right ? left.length : 0)));
  const shown = lines.map(({ left, right }) => (right ? `${left.padEnd(width)}  ${right}` : left));
  const mappings = lines.flatMap(({ to }, line) =>
    to && to.start.line >= firstLine
      ? [
          {
            from: {
              start: { line, character: 0 },
              end: { line, character: shown[line]?.length ?? 0 },
            },
            to,
          },
        ]
      : [],
  );
  return [
    {
      kind: "application/vnd.playground.code+json",
      data: { language: "text", text: shown.join("\n"), mappings },
    },
    ...note,
  ];
}
