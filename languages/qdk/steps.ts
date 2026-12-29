/** A program statement by statement with the kit's debugger: where it is, and the quantum state after it. */
import type { Range } from "@paidia/protocol";
import type { TextDocument } from "@paidia/worker";
import type { Failure } from "qsharp-lang/lib/web/qsc_wasm.js";
import { cut } from "../chart.ts";
import type { Left } from "./chart.ts";
import { failuresOf, fileOf, type Kit, programOf, TIME } from "./engine.ts";

/** What the debugger answers after the last statement, and where the program failed. */
const ENDED = 4;
const FAILED = 5;
/** Amplitudes of one state: with more, a program of many statements would take minutes. */
const MAX_STATES = 1 << 12;

/** A statement and what it left. */
export interface Step extends Left {
  text: string;
  range: Range;
  /** The events of what it printed. */
  events: string[];
}

/** An amplitude as the debugger writes it: `0.5000−0.5000𝑖`. */
const parsed = (value: string): [number, number] => {
  const [real = 0, imaginary = 0] =
    value
      .replaceAll("−", "-")
      .match(/[+-]?[\d.]+/g)
      ?.map(Number) ?? [];
  return [real, imaginary];
};

const offsetOf = (lines: string[], { line, character }: Range["start"]) =>
  lines.slice(0, line).reduce((sum, l) => sum + l.length + 1, character);

/** Whether a statement starts at `offset`: the debugger stops at some parts of one too. */
const startsAt = (text: string, offset: number) =>
  /(^|[;{})])\s*$/.test(
    text
      .slice(0, offset)
      .replace(/"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//g, (part) =>
        part[0] === '"' ? '""' : "",
      ),
  );

/** The steps in the reader's code, at most `most` and as many as fit into the time; `more`: there would be others. */
export function stepsOf(
  kit: Kit,
  document: TextDocument,
  text: string,
  most: number,
): { steps: Step[]; more: boolean; failures: Failure[] } {
  const file = fileOf(document);
  const lines = text.split("\n");
  const service = new kit.DebugService();
  const program = programOf(document, text);
  // The qubits are given back with the last statement: an empty one after it leaves the state to be seen.
  const stepped = document.languageId === "openqasm" ? programOf(document, `${text}\n{}`) : program;
  if (service.load_program(stepped, undefined) !== "")
    return { steps: [], more: false, failures: failuresOf(kit, program) };
  const stops = new Uint32Array(service.get_breakpoints(file).spans.map((stop) => stop.id));
  const steps: Step[] = [];
  let events: string[] = [];
  const until = performance.now() + TIME;
  for (;;) {
    const { id } = service.eval_next((event) => events.push(event), stops);
    const { frames } = service.get_stack_frames();
    const last = steps.at(-1);
    const state = new Map(
      service.capture_quantum_state().entries.map((e) => [e.name, parsed(e.value)]),
    );
    // At its very end the program has given its qubits back.
    if (last && (state.size > 0 || last.state.size === 0)) last.state = state;
    if (last) last.events.push(...events);
    events = [];
    if (id === ENDED) return { steps, more: false, failures: [] };
    // The debugger does not say why. Another run does, unless chance leads it elsewhere.
    if (id === FAILED) return { steps, more: false, failures: failuresOf(kit, program) };
    if (steps.length === most || state.size > MAX_STATES || performance.now() > until)
      return { steps, more: true, failures: [] };
    const { source, span } = frames.at(-1)?.location ?? {};
    if (source !== file || !span) continue;
    if (last)
      last.values = service
        .get_locals(frames.length - 1)
        .variables.filter(({ value }) => !/Qubit|->|=>/.test(value))
        .map(({ name, value }) => ({ name, value: cut(value, 200) }));
    const [from, to] = [offsetOf(lines, span.start), offsetOf(lines, span.end)];
    if (id === 0 && span.start.line < lines.length && startsAt(text, from))
      steps.push({
        text: text.slice(from, to),
        range: span,
        state: new Map(),
        values: [],
        events: [],
      });
  }
}
