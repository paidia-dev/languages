/**
 * What the outputs show of a machine (machine.ts): its registers and flags, the
 * memory the program wrote, and the memory the assembler filled beside its
 * source.
 */
import type { Item } from "@paidia/protocol";
import type { Cache } from "./asim.ts";
import type { Program } from "./assembler.ts";
import type { Machine } from "./machine.ts";
import { definitions, mask } from "./scan.ts";

type Cell = string | number | boolean | null;
type Mapping = Record<"from" | "to", { start: Place; end: Place }>;
type Place = { line: number; character: number };

const MAX_ROWS = 256;
/** The most lines of the listing. */
const MAX_LINES = 4096;
/** The bytes of data in one line of it. */
const ROW = 8;
/** The most characters of a string in one row of the memory. */
const MAX_TEXT = 16;

const table = (columns: string[], rows: Cell[][]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns, rows },
});
const text = (value: string): Item => ({ kind: "text/plain", data: value });

export const hex = (value: bigint | number, digits = 1) =>
  `0x${value.toString(16).padStart(digits, "0")}`;

/** A number if JSON carries it whole, else its digits. */
export const whole = (value: bigint): string | number =>
  BigInt(Number(value)) === value && Number.isSafeInteger(Number(value))
    ? Number(value)
    : String(value);

/** The registers the program names or changed, then the flags and the counters. */
export function registers(machine: Machine, source: string): Item[] {
  const code = mask(source);
  const named = new Set(
    [...code.matchAll(/(?<![\w.$])(?:[wx](\d|[12]\d|30)|(fp)|(lr))(?![\w.$])/gi)].map((m) =>
      m[2] ? 29 : m[3] ? 30 : Number(m[1]),
    ),
  );
  const rows: Cell[][] = [];
  const add = (name: string, value: bigint) =>
    rows.push([name, hex(BigInt.asUintN(64, value)), whole(BigInt.asIntN(64, value))]);
  for (let i = 0; i <= 30; i++) {
    const value = machine.register_file[i] ?? 0n;
    if (named.has(i) || value !== 0n) add(`x${i}`, value);
  }
  const sp = machine.register_file[31] ?? 0n;
  // It starts at the end of the memory.
  if (sp !== BigInt(machine.writes.length) || /(?<![\w.$])w?sp(?![\w.$])/i.test(code))
    add("sp", sp);
  const flag = (bit: number) => (machine.nzcv >> bit) & 1;
  return [
    ...(rows.length > 0 ? [table(["Register", "Hexadecimal", "Signed"], rows)] : []),
    table(
      ["N", "Z", "C", "V", "pc", "Instructions"],
      [[flag(3), flag(2), flag(1), flag(0), hex(machine.pc), machine.ncycles]],
    ),
  ];
}

const count = (n: number, of: string) => `${n} ${of}${n === 1 ? "" : "s"}`;

function cacheRow(cache: Cache): Cell[] {
  const share = (hits: number, misses: number) =>
    hits + misses === 0 ? "none" : `${hits} of ${hits + misses}`;
  const hits = cache.fetch_hits + cache.read_hits + cache.write_hits;
  const all = hits + cache.fetch_misses + cache.read_misses + cache.write_misses;
  return [
    [
      count(cache.line_size, "word"),
      count(cache.nlines, "line"),
      count(cache.nways, "way"),
      ["lru", "fifo", "random", "cycle"][cache.replacement_strategy],
      cache.write_back ? "writeback" : "writethrough",
    ].join(", "),
    share(cache.fetch_hits, cache.fetch_misses),
    share(cache.read_hits, cache.read_misses),
    share(cache.write_hits, cache.write_misses),
    all === 0 ? null : `${((100 * hits) / all).toFixed(1)} %`,
  ];
}

/** What the program wrote, by address, and what its caches would have held. */
export function memory(machine: Machine): Item[] {
  const { writes } = machine;
  const view = machine.memory.memory;
  const rows: Cell[][] = [];
  let more = 0;
  const printable = (at: number) => {
    const byte = view?.getUint8(at) ?? 0;
    return (byte >= 32 && byte < 127) || byte === 10 || byte === 0;
  };
  for (let at = 0; view && at < writes.length; at++) {
    const size = writes[at];
    if (!size) continue;
    if (rows.length === MAX_ROWS) {
      more++;
      continue;
    }
    const label = machine.labelAt(at);
    // Neighbouring bytes of text are one row.
    let end = at;
    while (end < writes.length && end - at < MAX_TEXT && writes[end] === 1 && printable(end)) end++;
    if (end - at > 1) {
      const bytes = Array.from({ length: end - at }, (_, i) => view.getUint8(at + i));
      rows.push([
        hex(at),
        label,
        bytes.map((b) => b.toString(16).padStart(2, "0")).join(" "),
        JSON.stringify(String.fromCharCode(...bytes)).replaceAll("\\u0000", "\\0"),
      ]);
      at = end - 1;
      continue;
    }
    const value =
      size === 8
        ? view.getBigUint64(at, true)
        : BigInt(
            size === 4
              ? view.getUint32(at, true)
              : size === 2
                ? view.getUint16(at, true)
                : view.getUint8(at),
          );
    rows.push([hex(at), label, hex(value, 2 * size), whole(BigInt.asIntN(8 * size, value))]);
  }
  return [
    rows.length > 0
      ? table(["Address", "Label", "Hexadecimal", "Value"], rows)
      : text("The program wrote nothing to the memory."),
    ...(more > 0 ? [text(`and ${more} more places`)] : []),
    ...(machine.caches.length > 0
      ? [
          table(
            ["Cache", "Instructions found", "Reads found", "Writes found", "In all"],
            machine.caches.map(cacheRow),
          ),
        ]
      : []),
  ];
}

/** A `nop` that aligns the code after it. */
const NOP = 0xd503201f;

/**
 * The assembled program: each instruction as its address, its word and the
 * statement it comes from; data as its bytes and, where they are text, that.
 */
export function listing(program: Program, source: string): Item[] {
  const { image, code, sections, labels } = program;
  const view = new DataView(image.buffer, image.byteOffset, image.length);
  const sources = source.split("\n");
  const written = new Map(definitions(source).map((d) => [d.name, d]));
  const lines: { left: string; right: string; to?: Mapping["to"] }[] = [];
  let label = 0;
  for (const { name, start, end, code: runs } of sections) {
    lines.push({ left: name, right: "" });
    let shown: number | undefined;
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
      const index = code.get(at);
      const word = at % 4 === 0 && at + 4 <= end ? view.getUint32(at, true) : 0;
      if (index !== undefined || (runs && word === NOP)) {
        const to = index === undefined ? undefined : program.rangeOf(index);
        const statement = to
          ? (sources[to.start.line] ?? "").slice(to.start.character, to.end.character)
          : "nop, to align the next";
        lines.push({
          left: `${address}  ${word.toString(16).padStart(8, "0")}`,
          // A macro's statement stands once beside all it made.
          right: index !== undefined && index === shown ? "" : statement,
          ...(to ? { to } : {}),
        });
        shown = index;
        at += 4;
        continue;
      }
      // Data, up to the next label or instruction.
      let stop = Math.min(end, labels[label]?.[1] ?? end);
      if (runs) for (let i = at + 1; i < stop; i++) if (code.has(i)) stop = i;
      const next = image.subarray(at, stop).findIndex((byte) => byte !== 0);
      const zeros = next < 0 ? stop - at : next;
      if (zeros > ROW) {
        const size = zeros === stop - at ? zeros : zeros - (zeros % ROW);
        lines.push({ left: `${address}  ${size} bytes of 0`, right: "" });
        at += size;
        continue;
      }
      const bytes = [...image.subarray(at, Math.min(at + ROW, stop))];
      const readable = bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "."));
      lines.push({
        left: `${address}  ${bytes.map((b) => b.toString(16).padStart(2, "0")).join(" ")}`,
        right: bytes.some((b) => b >= 32 && b < 127) ? readable.join("") : "",
      });
      at += bytes.length;
    }
  }
  if (lines.length === 0) return [];
  if (lines.length >= MAX_LINES) lines.push({ left: "…", right: "" });
  const width = Math.max(...lines.map(({ left, right }) => (right ? left.length : 0)));
  const shown = lines.map(({ left, right }) => (right ? `${left.padEnd(width)}  ${right}` : left));
  const mappings: Mapping[] = lines.flatMap(({ to }, line) =>
    to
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
  ];
}
