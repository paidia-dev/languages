/** Watches a program's steps (../steps.ts) in the simulator. */
import type { Item, StateCell } from "@paidia/protocol";
import {
  type Look,
  number,
  type Place,
  type Printed,
  parts,
  real,
  type Seen,
  type Store,
  Steps,
} from "../steps.ts";
import type { Problem } from "./assemble.ts";
import type { Dialect, Precision } from "./dialect.ts";
import type { Console } from "./execute.ts";
import { FLOAT, HEAP, names, SIZE } from "./memory.ts";
import { errors, lineOf, report, run, type Status, type Watch } from "./program.ts";
import { statementOn } from "./scan.ts";
import { readable, title } from "./show.ts";
import { KIND, layout, type Program, type Simulator } from "./simulator.ts";

const PAGE = 4096;
/** How much of the heap and of the stack a number may point into. More would take common numbers for addresses. */
const ROOM = 2 ** 20;
/** Where `gp` points. */
const GLOBAL = 0x10008000;

/** What gives a part of the data as it is now, before the program runs. */
function start(program: Program, items: ReturnType<typeof layout>): Look["initial"] {
  const pages = new Map<number, Uint8Array>();
  for (const { address, length, kind } of items)
    if (kind === KIND.data)
      for (let at = address - (address % PAGE); at < address + length; at += PAGE)
        if (!pages.has(at)) pages.set(at, Uint8Array.from(program.readMemoryBytes(at, PAGE)));
  return (address, size) => {
    const from = address % PAGE;
    return pages.get(address - from)?.slice(from, from + size) ?? new Uint8Array(size);
  };
}

/** Watches a program that has not started. */
function watch(program: Program, dialect: Dialect, text: string, firstLine: number) {
  const width = dialect.width(text);
  const items = layout(program);
  const [label, labelOfCode] = [names(program), names(program, true)];
  const statements = new Map(
    Array.from(program.getCompiledStatements(), (one) => {
      const line = one.sourceLine - 1;
      const encoded = readable(one, dialect);
      return [one.address, { line, encoded, ...statementOn(text, line) }] as const;
    }),
  );
  // `li`, `la` and their like are several instructions.
  const part = parts(new Map(Array.from(statements, ([at, { line }]) => [at, line])));
  const stack = dialect.whole.findIndex(([name]) => name === "sp" || name === "$sp");
  const top = Number(BigInt.asUintN(32, dialect.bits(program)[stack] ?? 0n));

  const known = new Map<bigint, Place | undefined>();
  const find = (address: number): Place | undefined => {
    const own = statements.get(address);
    // A call at the end of the code also has an address to come back to.
    if (own || statements.has(address - 4)) {
      const isReaders = own && own.line >= firstLine;
      return { name: labelOfCode(address), range: isReaders ? own.range : undefined };
    }
    const isData = items.some(
      ({ address: at, length, kind }) =>
        kind !== KIND.code && address >= at && address <= at + length,
    );
    if (isData) return { name: label(address) };
    const isElsewhere = [HEAP, top - ROOM].some((at) => address >= at && address <= at + ROOM);
    return isElsewhere || address === GLOBAL ? {} : undefined;
  };
  const leads = (bits: bigint) => {
    if (!known.has(bits)) known.set(bits, find(Number(bits)));
    return known.get(bits);
  };

  /** What was put into a register for floating-point numbers last. */
  const put = new Map<number, Precision>();
  const floating = (): StateCell[] =>
    dialect.floatingBits(program).flatMap(({ bits, width }, i) => {
      // The second half of a number in two registers.
      if (dialect.puts && i % 2 === 1 && put.get(i - 1) === "d") return [];
      const what = put.get(i) ?? (width === 64 ? "d" : "s");
      const value = what === "w" ? number(bits, 32) : { value: real(bits, what === "d" ? 64 : 32) };
      return [{ name: title(dialect.floating[i] ?? []), ...value }];
    });
  const seen = (): Seen => {
    const all = dialect.bits(program);
    // The first is always 0.
    const registers = all.slice(1).map(
      (bits, i): StateCell => ({
        name: title(dialect.whole[i + 1] ?? []),
        ...number(bits, width, leads(BigInt.asUintN(width, bits))),
      }),
    );
    const { halves = [], flags = [] } = dialect.more?.(program) ?? {};
    for (const [name, bits] of halves) registers.push({ name, ...number(bits, 32) });
    return {
      registers,
      others: [{ title: "Floating point", cells: [...floating(), ...flags] }],
      sp: Number(BigInt.asUintN(32, all[stack] ?? 0n)),
    };
  };

  const steps = new Steps(
    {
      word: width === 64 ? 8 : 4,
      top,
      bottom: top - ROOM,
      read: (address, size) => Uint8Array.from(program.readMemoryBytes(address, size)),
      initial: start(program, items),
      label,
      leads,
    },
    seen(),
  );

  let stores: Store[] = [];
  let printed: Printed[] = [];
  /** The instruction that runs. */
  let at: number | undefined;
  /** Notes the instruction that was run last; `ended`: the program goes on nowhere. */
  const note = (ended = false) => {
    // A program that ran past its last instruction has taken no step there.
    const statement = at === undefined ? undefined : statements.get(at);
    if (at === undefined || !statement) return;
    const { line, encoded, text, range } = statement;
    const puts = dialect.puts?.(encoded);
    if (puts) put.set(puts.register, puts.what);
    const isReaders = line >= firstLine;
    const next = program.programCounter;
    steps.add(
      {
        title: [
          isReaders ? "" : `${lineOf(program, at, firstLine)}: `,
          part(at) ? `${text}: ${encoded}` : text,
        ].join(""),
        ...(isReaders ? { range } : {}),
        stores,
        printed,
        next: ended || next === at + 4 ? undefined : lineOf(program, next, firstLine),
      },
      seen(),
    );
    at = undefined;
    stores = [];
    printed = [];
  };
  const watching: Watch = {
    stored: (address, mark) =>
      stores.push({ address, size: mark & SIZE, isReal: (mark & FLOAT) > 0 }),
    step() {
      note();
      at = program.programCounter;
      return !steps.full;
    },
  };
  return {
    steps,
    watching,
    note,
    print: (stream: Printed["stream"], text: string) => printed.push({ stream, text }),
  };
}

/** Runs a program an instruction at a time, to its end or until there are steps enough. */
export async function steps(
  simulator: Simulator,
  { dialect, text, firstLine }: { dialect: Dialect; text: string; firstLine: number },
  argv: string[],
  io: Omit<Console, "write">,
  /** The kinds of items that the page shows. */
  kinds: readonly string[],
): Promise<{ status: Status; items: Item[]; message?: string }> {
  let made: ReturnType<typeof watch> | undefined;
  const ran: Problem[] | Awaited<ReturnType<typeof run>> = await run(
    simulator,
    dialect,
    text,
    argv,
    { ...io, write: (stream, printed) => made?.print(stream, printed) },
    (program) => {
      made = watch(program, dialect, text, firstLine);
      return made.watching;
    },
  );
  if (Array.isArray(ran)) return { status: "error", items: errors(ran, firstLine) };
  const { outcome } = ran;
  const { status, items } = report(ran, dialect, text, firstLine);
  if (!made || outcome.by === "nothing") return { status, items };
  if (outcome.by === "stopped") return { status: "ok", items: made.steps.items(true, kinds) };
  made.note(true);
  made.steps.end(items);
  return {
    status,
    items: made.steps.items(false, kinds),
    ...(outcome.by === "fault" ? { message: outcome.message } : {}),
  };
}
