/** Watches a program's steps (../steps.ts) in the simulator: its registers, flags and memory. */
import type { Item } from "@paidia/protocol";
import { type Change, type Printed, type Step, Steps } from "../steps.ts";
import type { Problem } from "./assemble.ts";
import { type Dialect, hex } from "./dialect.ts";
import type { Console } from "./execute.ts";
import { cells, names, SIZE, TOP, whole } from "./memory.ts";
import { errors, lineOf, report, run, type Status, type Watch } from "./program.ts";
import { statementOn } from "./scan.ts";
import { readable, title } from "./show.ts";
import { layout, type Program, type Simulator } from "./simulator.ts";

const STACK = "sp";

/** What stands in the memory where the program wrote nothing yet. */
function start(program: Program, sp: number): Map<number, number> {
  const bytes = new Map<number, number>();
  const read = (address: number, length: number) => {
    const found = program.readMemoryBytes(address, length);
    for (let i = 0; i < length; i++) bytes.set(address + i, (found[i] ?? 0) & 255);
  };
  for (const { address, length } of layout(program)) read(address, length);
  // The program's arguments.
  if (sp < TOP) read(sp, TOP - sp);
  return bytes;
}

class Watching implements Watch {
  readonly steps = new Steps();
  readonly #program: Program;
  readonly #dialect: Dialect;
  readonly #text: string;
  readonly #firstLine: number;
  readonly #statements: Map<number, { line: number; encoded: string }>;
  /** How many instructions a line has. */
  readonly #ofLine = new Map<number, number>();
  readonly #name: (address: number) => string;
  readonly #memory: Map<number, number>;
  #stores: Change[] = [];
  #printed: Printed[] = [];
  #at: number;
  #before: ReturnType<Watching["state"]> | undefined;

  constructor(program: Program, dialect: Dialect, text: string, firstLine: number) {
    this.#program = program;
    this.#dialect = dialect;
    this.#text = text;
    this.#firstLine = firstLine;
    this.#at = program.programCounter;
    this.#name = names(program);
    const sp = dialect.whole.findIndex((names) => names.some((n) => n.replace("$", "") === STACK));
    this.#memory = start(program, Number(BigInt.asUintN(32, dialect.bits(program)[sp] ?? 0n)));
    this.#statements = new Map(
      Array.from(program.getCompiledStatements(), (one) => {
        const line = one.sourceLine - 1;
        this.#ofLine.set(line, (this.#ofLine.get(line) ?? 0) + 1);
        return [one.address, { line, encoded: readable(one, dialect) }];
      }),
    );
  }

  state() {
    return {
      whole: this.#dialect.bits(this.#program),
      floating: this.#dialect.floatingCells(this.#program),
      rest: new Map(this.#dialect.rest(this.#program, "")),
    };
  }

  print(stream: Printed["stream"], text: string) {
    this.#printed.push({ stream, text });
  }

  stored(address: number, mark: number) {
    const size = mark & SIZE;
    const old = Uint8Array.from({ length: size }, (_, i) => this.#memory.get(address + i) ?? 0);
    const now = Uint8Array.from(this.#program.readMemoryBytes(address, size));
    for (const [i, byte] of now.entries()) this.#memory.set(address + i, byte);
    const [digits, value] = cells(now, mark);
    this.#stores.push([
      `${hex(address)} ${this.#name(address)}`.trim(),
      cells(old, mark)[1],
      value,
      digits,
    ]);
  }

  step(): boolean {
    this.note();
    this.#at = this.#program.programCounter;
    this.#before = this.state();
    return !this.steps.full;
  }

  /** Notes the instruction that was run last; `ended`: the program goes on nowhere. */
  note(ended = false) {
    const before = this.#before;
    const statement = this.#statements.get(this.#at);
    this.#before = undefined;
    // A program that ran past its last instruction has taken no step there.
    if (!before || !statement) return;
    const { line, encoded } = statement;
    const { text, range } = statementOn(this.#text, line);
    const next = this.#program.programCounter;
    const own = line >= this.#firstLine;
    const step: Step = {
      // `li`, `la` and their like are several instructions.
      title: [
        own ? "" : `${lineOf(this.#program, this.#at, this.#firstLine)}: `,
        (this.#ofLine.get(line) ?? 0) > 1 ? `${text}: ${encoded}` : text,
      ].join(""),
      changes: [...this.#changes(before, encoded), ...this.#stores],
      printed: this.#printed,
      next:
        ended || next === this.#at + 4 ? undefined : lineOf(this.#program, next, this.#firstLine),
    };
    if (own) step.range = range;
    this.steps.add(step);
    this.#stores = [];
    this.#printed = [];
  }

  #changes(before: ReturnType<Watching["state"]>, encoded: string): Change[] {
    const dialect = this.#dialect;
    const width = dialect.width(this.#text);
    const after = this.state();
    const found = after.whole.flatMap((bits, i): Change[] => {
      const old = before.whole[i] ?? 0n;
      if (bits === old) return [];
      const signed = (value: bigint) => whole(BigInt.asIntN(width, value));
      const name = title(dialect.whole[i] ?? []);
      return [[name, signed(old), signed(bits), hex(BigInt.asUintN(width, bits), width / 4)]];
    });
    for (const [i, { cells }] of after.floating.entries()) {
      const [value, bits] = dialect.floatingValue(cells, encoded);
      const [old, was] = dialect.floatingValue(before.floating[i]?.cells ?? [], encoded);
      if (value === "" || (value === old && bits === was)) continue;
      found.push([title(dialect.floating[i] ?? []), old, value, bits]);
    }
    for (const name of new Set([...before.rest.keys(), ...after.rest.keys()])) {
      const [old = 0, now = 0] = [before.rest.get(name), after.rest.get(name)];
      if (old !== now) found.push([name, old, now, null]);
    }
    return found;
  }
}

/** Runs a program an instruction at a time, to its end or until there are steps enough. */
export async function steps(
  simulator: Simulator,
  { dialect, text, firstLine }: { dialect: Dialect; text: string; firstLine: number },
  argv: string[],
  io: Omit<Console, "write">,
): Promise<{ status: Status; items: Item[]; message?: string }> {
  let watching: Watching | undefined;
  const ran: Problem[] | Awaited<ReturnType<typeof run>> = await run(
    simulator,
    dialect,
    text,
    argv,
    { ...io, write: (stream, printed) => watching?.print(stream, printed) },
    (program) => {
      const made = new Watching(program, dialect, text, firstLine);
      watching = made;
      return {
        stored: (address, mark) => made.stored(address, mark),
        step: () => made.step(),
      };
    },
  );
  if (Array.isArray(ran)) return { status: "error", items: errors(ran, firstLine) };
  const { outcome } = ran;
  const { status, items } = report(ran, dialect, text, firstLine);
  const seen = watching?.steps;
  if (!seen || outcome.by === "nothing") return { status, items };
  if (outcome.by === "stopped") return { status: "ok", items: seen.items(true) };
  watching?.note(true);
  seen.end(items);
  return {
    status,
    items: seen.items(false),
    ...(outcome.by === "fault" ? { message: outcome.message } : {}),
  };
}
