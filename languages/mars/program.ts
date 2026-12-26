/** A program that ran: what its outputs show, and what to say of how it ended. */
import type { Item } from "@paidia/protocol";
import { endedWith, NO_INSTRUCTION } from "../ended.ts";
import { assemble, type Problem } from "./assemble.ts";
import type { Dialect } from "./dialect.ts";
import { type Console, execute, MAX_MS, type Outcome } from "./execute.ts";
import { type Stored, Written } from "./memory.ts";
import { explainFault } from "./messages.ts";
import { definitionOf, entry, mask, statementOn } from "./scan.ts";
import type { Program, Simulator } from "./simulator.ts";

export type Status = "ok" | "error";

export interface Ran {
  /** It holds until its simulator gets another one. */
  program: Program;
  outcome: Outcome;
  /** How many it executed. */
  instructions: number;
  written: Written;
  /** The registers as the program started. */
  before: bigint[];
}

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text: `${text}\n` },
});

/** A line of the document by its number in the reader's code, which starts at `firstLine`. */
export const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the page's setup` : `line ${line - firstLine + 1}`;

/** The errors of a program that did not assemble, as text. */
export const errors = (problems: Problem[], firstLine: number): Item[] => [
  stderr(
    problems
      .filter((p) => p.severity === 1)
      .map((p) => `${lineName(p.range.start.line, firstLine)}: ${p.message}`)
      .join("\n"),
  ),
];

/** Watches the steps of a program (steps.ts). */
export interface Watch {
  stored: Stored;
  /** Before each instruction; false: the program is not run further. */
  step(): boolean;
}

/** Assembles a text and runs it, in a simulator that no other run is in. */
export async function run(
  simulator: Simulator,
  dialect: Dialect,
  text: string,
  argv: string[],
  io: Console,
  watching?: (program: Program) => Watch,
): Promise<Problem[] | Ran> {
  const { problems, program } = assemble(simulator, dialect, text);
  if (!program) return problems;
  program.setUndoEnabled(false);
  program.setProgramArguments(argv);
  program.initialize(false);
  const watch = watching?.(program);
  const written = new Written(program, watch?.stored);
  const before = dialect.bits(program);
  const start = program.programCounter;
  const earlier = program.getInstructionsExecuted();
  const outcome: Outcome = Array.from(program.getCompiledStatements()).some(
    ({ address }) => address === start,
  )
    ? await execute(program, io, watch?.step)
    : { by: "nothing" };
  const instructions = program.getInstructionsExecuted() - earlier;
  return { program, outcome, instructions, written, before };
}

/** Where a program started, if that may be why it went astray. */
function where(text: string): string {
  const main = definitionOf(text, "main");
  if (!main) return "";
  // It started in a function that stands above.
  if (!entry(text)) return ". Without `.globl main` a program starts at its first instruction";
  const above = mask(text).split("\n").slice(0, main.line);
  return entry(text) === "main" && above.some((line) => /\b(?:call|jal|bal)\s+main\b/.test(line))
    ? ". This one started at `main`, which is global, and not at its first instruction"
    : "";
}

/** The line of the instruction at an address, in words. */
export function lineOf(program: Program, address: number, firstLine: number): string {
  const found = Array.from(program.getCompiledStatements()).find((s) => s.address === address);
  return found
    ? lineName(found.sourceLine - 1, firstLine)
    : `address 0x${(address >>> 0).toString(16).padStart(8, "0")}`;
}

/** What to say of how a program ended, and whether that is an error. */
export function report(
  { program, outcome, instructions }: Ran,
  dialect: Dialect,
  text: string,
  firstLine: number,
): { status: Status; items: Item[] } {
  const lineAt = (address: number) => lineOf(program, address, firstLine);
  const note = (said: string) => ({ status: "ok" as const, items: [stderr(said)] });
  switch (outcome.by) {
    case "fault": {
      const { line } = outcome;
      const statement = line === null ? "" : statementOn(text, line - 1).text;
      let message = explainFault(outcome, statement, dialect);
      if (/jump to 0x0+$/.test(outcome.message)) message += where(text);
      if (line === null) return { status: "error", items: [stderr(message)] };
      const { range } = statementOn(text, line - 1);
      return {
        status: "error",
        items: [
          stderr(`${lineName(line - 1, firstLine)}: ${message}`),
          {
            kind: "application/vnd.playground.diagnostics+json",
            data: [{ range, severity: 1, source: dialect.tool, message }],
          },
        ],
      };
    }
    case "time":
      return {
        status: "error",
        items: [
          stderr(
            `The program did not end: stopped after ${MAX_MS / 1000} seconds and ${instructions.toLocaleString("en")} instructions, at ${lineAt(program.programCounter)}.`,
          ),
        ],
      };
    case "exit":
      return outcome.code === 0
        ? { status: "ok", items: [] }
        : { status: "error", items: [stderr(endedWith(outcome.code))] };
    case "breakpoint":
      return note(`Stopped by \`ebreak\` on ${lineAt(program.programCounter - 4)}.`);
    case "end":
      return note(`The program ran past its last instruction: ${dialect.exit} end one.`);
    case "nothing":
      return note(NO_INSTRUCTION);
    case "stopped":
      return { status: "error", items: [] };
  }
}
