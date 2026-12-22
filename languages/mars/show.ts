/** What the outputs show beside the memory (memory.ts): the registers, and the encoded program. */
import type { Item } from "@paidia/protocol";
import { type Cell, type Dialect, hex, type Names } from "./dialect.ts";
import { whole } from "./memory.ts";
import { definitions, has, mask, statementOn } from "./scan.ts";
import { KIND, layout, type Program, type Statement } from "./simulator.ts";

type Range = { start: Place; end: Place };
type Place = { line: number; character: number };

/** The most lines of the listing. */
const MAX_LINES = 4096;
/** The bytes of data in one line of it. */
const ROW = 8;

const table = (columns: string[], rows: Cell[][]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns, rows },
});

/** `t0 (x5)` */
const title = ([name = "", ...others]: Names) =>
  others.length > 0 ? `${name} (${others.join(", ")})` : name;

/** What to say if a page's hidden setup, the lines above `firstLine`, has instructions. */
export const included = (program: Program, firstLine: number): Item[] =>
  Array.from(program.getCompiledStatements()).some(({ sourceLine }) => sourceLine <= firstLine)
    ? [
        {
          kind: "text/plain",
          data: "The page's setup is a part of this program: what it did is shown too.",
        },
      ]
    : [];

/** The registers that the reader's code names or the program changed, then what else it left. */
export function registers(
  program: Program,
  dialect: Dialect,
  /** `dialect.bits` as the program started. */
  before: bigint[],
  text: string,
  /** Where the reader's code starts, below a page's hidden setup. */
  firstLine: number,
): Item[] {
  const code = mask(text).split("\n").slice(firstLine).join("\n");
  const named = (names: Names) => names.some((name) => has(code, name));
  const width = dialect.width(text);
  const rows = dialect.bits(program).flatMap((bits, i): Cell[][] => {
    const names = dialect.whole[i] ?? [];
    // The first is always 0.
    if (i === 0 || (bits === before[i] && !named(names))) return [];
    const value = BigInt.asUintN(width, bits);
    return [[title(names), hex(value, width / 4), whole(BigInt.asIntN(width, value))]];
  });
  const floating = dialect.floatingCells(program).flatMap(({ zero, cells }, i): Cell[][] => {
    const names = dialect.floating[i] ?? [];
    return zero && !named(names) ? [] : [[title(names), ...cells]];
  });
  const rest: [string, Cell][] = [
    ...dialect.rest(program, code),
    ["pc", hex(program.programCounter >>> 0)],
    ["Instructions", program.getInstructionsExecuted()],
  ];
  return [
    ...(rows.length > 0 ? [table(["Register", "Hexadecimal", "Signed"], rows)] : []),
    ...(floating.length > 0 ? [table(["Register", ...dialect.floatingColumns], floating)] : []),
    table(
      rest.map(([name]) => name),
      [rest.map(([, value]) => value)],
    ),
  ];
}

/**
 * An encoded instruction with its numbers in decimal, and a branch with the address it goes to:
 * the simulators write each as 8 hexadecimal digits, and a branch with its distance.
 */
function readable({ address, assemblyStatement }: Statement, dialect: Dialect): string {
  const statement = assemblyStatement.trim();
  const name = /^\S+/.exec(statement)?.[0] ?? "";
  const last = statement.lastIndexOf("0x");
  return statement.replace(/\b0x([0-9a-f]{8})\b/g, (_, digits, at) => {
    const value = Number.parseInt(digits, 16);
    if (dialect.jumps.test(name)) return hex(value);
    if (at === last && dialect.branches.test(name))
      return hex(dialect.target(address, value | 0) >>> 0);
    return /^(lui|auipc)$/.test(name) ? hex(value, 1) : String(value | 0);
  });
}

interface Line {
  left: string;
  /** The instruction as it is encoded. */
  basic?: string;
  /** The statement of the text it comes from, beside the first of its instructions. */
  statement?: string;
  to?: Range;
}

/** How many numbers `getSymbolValues` holds of one. */
const SYMBOL = 4;

/** The program as it stands in the memory before it runs, from the reader's first line on. */
export function listing(
  program: Program,
  dialect: Dialect,
  text: string,
  firstLine: number,
  /** The addresses of the data that a page's setup makes. */
  hidden: Set<number>,
): Item[] {
  const statements = new Map(
    Array.from(program.getCompiledStatements(), (one) => [one.address >>> 0, one]),
  );
  const written = new Map(definitions(text).map((d) => [d.name, d]));
  const places = program.getSymbolValues();
  const above = (address: number) =>
    hidden.has(address) || (statements.get(address)?.sourceLine ?? Infinity) <= firstLine;
  const labels = Array.from(program.getSymbolNames(), (name, i) => ({
    name,
    address: (places[SYMBOL * i] ?? 0) >>> 0,
  }))
    .filter(({ name, address }) => {
      const line = written.get(name)?.line;
      return line === undefined ? !above(address) : line >= firstLine;
    })
    .sort((a, b) => a.address - b.address);
  const items = layout(program).filter(({ address }) => !above(address));

  const lines: Line[] = [];
  let section = "";
  let label = 0;
  let shown: number | undefined;
  const name = (upTo: number) => {
    for (; label < labels.length && (labels[label]?.address ?? 0) <= upTo; label++) {
      const own = written.get(labels[label]?.name ?? "");
      const start = own && { line: own.line, character: own.character };
      lines.push({
        left: `${labels[label]?.name}:`,
        ...(start
          ? { to: { start, end: { ...start, character: start.character + own.name.length } } }
          : {}),
      });
    }
  };
  for (let i = 0; i < items.length && lines.length < MAX_LINES; ) {
    const { address, length, kind, section: of } = items[i] as (typeof items)[number];
    if (of !== section) {
      // Labels at the end of the last one.
      name(address - 1);
      lines.push({ left: of });
      section = of;
    }
    name(address);
    const left = address.toString(16).padStart(8, "0");
    if (kind === KIND.code) {
      const one = statements.get(address);
      const line = (one?.sourceLine ?? 0) - 1;
      const { text: statement, range } = statementOn(text, line);
      lines.push({
        left: `${left}  ${((one?.binaryStatement ?? 0) >>> 0).toString(16).padStart(8, "0")}`,
        basic: one ? readable(one, dialect) : "",
        ...(line >= 0 ? { to: range } : {}),
        ...(line >= 0 && line !== shown ? { statement } : {}),
      });
      shown = line;
      i++;
      continue;
    }
    if (kind === KIND.reserved) {
      if (length > 0)
        lines.push({ left: `${left}  ${length} byte${length === 1 ? "" : "s"} of 0` });
      i++;
      continue;
    }
    // As many of its neighbours as are alike, up to the next label.
    const next = labels[label]?.address ?? Number.POSITIVE_INFINITY;
    let end = i + 1;
    for (let size = length; end < items.length; end++) {
      const item = items[end];
      if (item?.kind !== kind || item.length !== length || item.section !== of) break;
      size += length;
      if (item.address !== address + size - length || item.address >= next || size > ROW) break;
    }
    const bytes = Uint8Array.from(program.readMemoryBytes(address, (end - i) * length));
    const numbers = Array.from({ length: end - i }, (_, n) =>
      Array.from(bytes.subarray(n * length, (n + 1) * length), (byte) =>
        byte.toString(16).padStart(2, "0"),
      )
        .reverse()
        .join(""),
    );
    const characters = Array.from(bytes, (byte) =>
      byte >= 32 && byte < 127 ? String.fromCharCode(byte) : ".",
    ).join("");
    const data = `${left}  ${numbers.join(" ")}`;
    lines.push({
      left:
        length === 1 && /[^.]/.test(characters)
          ? `${data.padEnd(left.length + 2 + 3 * ROW)} ${characters}`
          : data,
    });
    i = end;
  }
  if (lines.length === 0) return [];
  if (lines.length >= MAX_LINES) lines.push({ left: "…" });
  else name(Number.POSITIVE_INFINITY);

  const width = Math.max(
    ...lines.map(({ basic = "", statement }) => (statement ? basic.length : 0)),
  );
  const out = lines.map(({ left, basic, statement }) =>
    [left, statement ? basic?.padEnd(width) : basic, statement].filter(Boolean).join("  "),
  );
  return [
    {
      kind: "application/vnd.playground.code+json",
      data: {
        language: "text",
        text: out.join("\n"),
        mappings: lines.flatMap(({ to }, line) =>
          to
            ? [
                {
                  from: {
                    start: { line, character: 0 },
                    end: { line, character: out[line]?.length ?? 0 },
                  },
                  to,
                },
              ]
            : [],
        ),
      },
    },
  ];
}
