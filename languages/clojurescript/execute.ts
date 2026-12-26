/**
 * Runs compiled programs, each in a worker of its own (./program.ts), which ends with the run. So
 * one that never ends is stopped with its worker, and the compiler stays warm. The next run's
 * worker is started once a run has ended, while the reader looks at the output.
 */
import type { Out } from "../javascript/console.ts";
import type { Program } from "./engine.ts";
import { nested } from "../nested.ts";
import type { Unit } from "./instance.ts";
import type { Call, Job, Judged, Said, Stop, Told } from "./program.ts";

/** A place of the program. Lines and columns count from 1, hidden lines from 0 down. */
export interface Place {
  file: string;
  line: number;
  column: number;
}

/** An error that ended a program. */
export interface Failure extends Partial<Place> {
  message: string;
  /** The data of an `ex-info`, printed. */
  data?: string | null;
  /** The program's calls it came through, the innermost first, each with the definition it is in. */
  calls: (Place & { name: string | null })[];
  /** Its cause, and that one's. */
  causes?: Cause[];
}

/** An error that another was made of, at the innermost of its calls. */
export type Cause = Pick<Failure, "message" | "data"> & Partial<Place>;

export interface Given {
  argv: string[];
  input: string;
  out: Out;
  /** Hears of a `prompt` that has no line left. */
  atEnd?(): void;
  signal: AbortSignal;
  /** A page's tests: their file, and who hears of each. */
  tests?: { file: string; begin(name: string): void; judged(failures: Broken[]): void };
}

/** Why a test failed. */
export type Broken = Omit<Judged, "error"> & { error?: Failure };

export type Execute = (
  program: Program,
  given: Given,
) => Promise<{ value?: string | null; error?: Failure }>;

export async function loadExecute(): Promise<Execute> {
  const files = ["runtime.js", "program.js"].map(async (file) => (await fetch(file)).blob());
  const start = nested(new Blob(await Promise.all(files), { type: "text/javascript" }));
  let spare: ReturnType<typeof start> | undefined = start();

  return async (program, { argv, input, out, atEnd, signal, tests }) => {
    const worker = spare ?? start();
    spare = undefined;
    // What the compiler knows of the places stays here.
    const units = program.units.map((unit): Unit => ({ ...unit, places: undefined }));
    try {
      const said = await new Promise<Extract<Said, { value: unknown } | { stop: unknown }>>(
        (resolve, reject) => {
          const stop = () => reject(new Error("The run was stopped"));
          if (signal.aborted) stop();
          signal.addEventListener("abort", stop, { once: true });
          worker.listen(
            (said: Said) => {
              if (said === "at end") atEnd?.();
              else if ("printed" in said)
                for (const { stream, text } of said.printed) out.print(stream, text);
              else if ("table" in said) out.table(said.table);
              else if ("begin" in said) tests?.begin(said.begin);
              else if ("judged" in said)
                tests?.judged(
                  said.judged.map(({ error, ...why }) => ({
                    ...why,
                    ...(error ? { error: failure(program, error) } : {}),
                  })),
                );
              else resolve(said);
            },
            (message) =>
              resolve({
                stop: {
                  message: message
                    ? `The program's worker failed: ${message}`
                    : "The browser started no worker for the program",
                  calls: [],
                },
              }),
          );
          worker.send({
            units,
            argv,
            input,
            ...(tests ? { tests: tests.file } : {}),
          } satisfies Job);
        },
      );
      return "stop" in said ? { error: failure(program, said.stop) } : said;
    } finally {
      worker.end();
      spare ??= start();
    }
  };
}

function failure({ units, place }: Program, { message, data, calls, causes, last }: Stop): Failure {
  const placedOf = (calls: Call[]) =>
    calls.flatMap(({ unit: number, line, column }: Call) => {
      const unit = units[number];
      if (!unit) return [];
      const at = place(unit, line, column) ?? unit;
      return at.line && at.column && unit.file
        ? [{ name: unit.name ?? null, file: unit.file, line: at.line, column: at.column }]
        : [];
    });
  const placed = placedOf(calls);
  const { file, line, column } = placed[0] ?? units[last ?? -1] ?? {};
  const cause = ({ message, data = null, calls }: Told): Cause => {
    const { name: _, ...at } = placedOf(calls)[0] ?? { name: null };
    return { message, data, ...at };
  };
  return {
    message,
    ...(data ? { data } : {}),
    ...(file && line && column ? { file, line, column } : {}),
    calls: placed,
    ...(causes ? { causes: causes.map(cause) } : {}),
  };
}
