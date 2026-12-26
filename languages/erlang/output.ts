/**
 * A run on a virtual machine of Erlang's, for each language there is on it: what the program
 * and its processes print streams as `text/x-ansi`, and what stops it ends the output, with a
 * diagnostic at its place; and a page's tests, one verdict each (docs/plan.md L67).
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext, Produced, TextDocument } from "@paidia/worker";
import { Checks, Report, secret } from "../checks.ts";
import { endedWith } from "../ended.ts";
import {
  type Answer,
  type Finding,
  Halted,
  type Io,
  type Machine,
  type Request,
  type Stream,
} from "./machine.ts";
import { program, range } from "./places.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const failure = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text: text.replace(/\n?$/, "\n") },
});

/**
 * Where in the document each finding is, as LSP has it. A warning about what the page put before
 * the reader's code is not the reader's to act on, so it is left out.
 */
export function placed(
  found: Finding[],
  { text, firstLine: first }: Pick<TextDocument, "text" | "firstLine">,
  source: string,
): Diagnostic[] {
  // A finding without a line is shown at the first of the reader's.
  const lineOf = (d: Finding) =>
    d.line === 0 ? first && first + 1 : d.line + (d.hidden ? 0 : first);
  const shown = found.filter((d) => !d.hidden || d.severity === 1);
  return shown.map((d) => ({
    range: range(text, lineOf(d), d.column),
    severity: d.severity,
    source,
    message: d.message,
  }));
}

/** Passes on what a program writes as text: a character cut between two writes comes whole. */
export function written(print: (stream: Stream, text: string) => void) {
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  return (stream: Stream, bytes: Uint8Array) =>
    print(stream, decoders[stream].decode(bytes, { stream: true }));
}

/** Why a run failed, in words. */
export const why = ({ halted, text }: Answer): string | undefined =>
  halted === undefined ? text : endedWith(halted);

/** What failed, for the output's pane, and what was found at its places in the text. */
export function ended(answer: Answer, document: TextDocument, source: string): Produced {
  const ok = answer.status === "ok";
  const text = why(answer);
  const items: Item[] = text && !ok ? [failure(text)] : [];
  const found = placed(answer.diagnostics ?? [], document, source);
  if (found.length > 0) items.push({ kind: DIAGNOSTICS, data: found });
  return { status: ok ? "ok" : "error", items };
}

/** So many at once: each takes memory of its own. */
const MOST = 4;

/** Rejects once the signal aborts. */
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

/**
 * The virtual machines of a worker, which every playground on a page shares. Each request has one
 * to itself until its answer. A run's ends with the run or at its Stop, whatever the program does,
 * so no program finds what another left. The next one starts then, while the reader looks at the
 * output: only a Run pressed at once waits for it.
 */
export function machines(start: () => Promise<Machine>, first: Machine) {
  /** Those no request has. They may still be starting. */
  const idle: Promise<Machine>[] = [Promise.resolve(first)];
  const waiting: ((machine: Promise<Machine>) => void)[] = [];
  let all = 1;
  /** Those that answer soon: the next request waits for one of them. */
  let soon = 0;

  const begin = () => {
    all++;
    return start();
  };
  const serve = () => {
    while (waiting.length > 0) {
      const machine = idle.pop() ?? (soon === 0 && all < MOST ? begin() : undefined);
      if (machine === undefined) return;
      waiting.shift()?.(machine);
    }
    while (idle.length > 1) {
      all--;
      void idle.pop()?.then(
        (m) => m.end(),
        () => {},
      );
    }
  };
  /** One for the next request, which need not wait for it to start. */
  const spare = () => {
    if (idle.length > 0 || soon > 0 || all === MOST) return;
    const next = begin();
    idle.push(next);
    // The request that would have had it tries again, and hears why.
    next.catch(() => {
      const at = idle.indexOf(next);
      if (at < 0) return;
      idle.splice(at, 1);
      all--;
    });
  };
  /** A machine, or the signal's reason if it aborts first. */
  const take = (signal: AbortSignal) =>
    new Promise<Machine>((resolve, reject) => {
      const given = (machine: Promise<Machine>) => {
        signal.removeEventListener("abort", left);
        machine.then(resolve, (error: unknown) => {
          all--;
          reject(error);
          serve();
        });
      };
      const left = () => {
        waiting.splice(waiting.indexOf(given), 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", left, { once: true });
      waiting.push(given);
      serve();
    });

  /** One request, on a machine of its own. A signal that aborts ends it. */
  return async (request: Request, signal: AbortSignal, io?: Io): Promise<Answer> => {
    signal.throwIfAborted();
    const machine = await take(signal);
    const brief = request.do !== "run" && !machine.light;
    if (brief) soon++;
    let keep = false;
    try {
      const asked = machine.ask(request, io);
      const answer = await (brief ? asked : Promise.race([asked, aborted(signal)]));
      keep = request.do !== "run" && answer.error === undefined;
      return answer;
    } finally {
      if (brief) soon--;
      if (keep) idle.push(Promise.resolve(machine));
      else {
        machine.end();
        all--;
      }
      serve();
      if (!keep) spare();
    }
  };
}

/**
 * The virtual machine of an editor's worker, which answers one request at a time and stays. After
 * one that ended it, as a text whose macros take all memory does, the next request gets a new one.
 */
export function checker(start: () => Promise<Machine>, first: Machine) {
  let machine: Promise<Machine> | undefined = Promise.resolve(first);
  let last: Promise<unknown> = Promise.resolve();
  const answered = async (request: Request): Promise<Answer> => {
    machine ??= start();
    const asked = machine;
    try {
      const answer = await (await asked).ask(request);
      if (answer.error !== undefined) throw new Error(answer.error);
      return answer;
    } catch (error) {
      machine = undefined;
      asked.then(
        (m) => m.end(),
        () => {},
      );
      if (!(error instanceof Halted)) throw error;
      const message = error.message.trim();
      const found: Finding = { line: 1, column: 0, severity: 1, message };
      return { status: "error", diagnostics: [found] };
    }
  };
  return (request: Request): Promise<Answer> => {
    const answer = last.then(() => answered(request));
    last = answer.catch(() => {});
    return answer;
  };
}

export interface Runner {
  /** One request; a program reaches `io`. That `playground.erl` itself failed is an error. */
  ask(request: Request, signal: AbortSignal, io?: Io): Promise<Answer>;
  /** The program, compiled and run. */
  run(context: ProduceContext): Promise<Produced>;
  /** The page's tests of the program. */
  check(context: ProduceContext): Promise<Produced>;
}

/**
 * Programs of `source` (`erlang`), each the file `file`, and a page's tests in the file `testsFile`, on a
 * virtual machine that has started.
 */
export async function runner(
  startMachine: () => Promise<Machine>,
  source: string,
  file: string,
  testsFile: string,
): Promise<Runner> {
  const request = machines(startMachine, await startMachine());

  const ask = async (...asked: Parameters<typeof request>) => {
    const answer = await request(...asked);
    if (answer.error !== undefined) throw new Error(answer.error);
    return answer;
  };

  const run = async (asked: ProduceContext) => {
    const { document, stdin, argv, print, signal, host } = asked;
    // Between a Stop and the program's end there is more to print, and `print` drops it.
    const write = written((stream, text) => {
      print(stream, text);
    });
    let answer: Answer;
    try {
      answer = await ask(
        {
          do: "run",
          ...program(document),
          file,
          stdin: stdin || (host.features.includes("input") ? null : ""),
          argv: argv ?? [],
        },
        signal,
        { write, input: () => asked.input() },
      );
    } catch (error) {
      if (!(error instanceof Halted)) throw error;
      answer = error.normal ? { status: "ok" } : { status: "error", text: error.message };
    }
    return ended(answer, document, source);
  };

  const check = async (asked: ProduceContext): Promise<Produced> => {
    const { document, tests, signal } = asked;
    if (tests === undefined) return { status: "ok" };
    const checks = new Checks(asked);
    const mark = secret();
    const found = new Map<string, Finding>();
    const report = new Report(
      checks,
      (message, line) => {
        const [said = ""] = message.split("\n");
        if (line !== "")
          found.set(line + said, { line: Number(line), column: 0, severity: 1, message: said });
        return message;
      },
      mark,
    );
    const marked = (list: Finding[]) => {
      const data = placed(list, document, source);
      return data.length > 0 ? [{ kind: DIAGNOSTICS, data }] : [];
    };
    let answer: Answer;
    try {
      answer = await ask(
        { do: "run", ...program(document), file, stdin: "", argv: [], tests, mark },
        signal,
        // What the program prints is not shown.
        {
          write: written((stream, text) => {
            if (stream === "stderr") report.write(text);
          }),
        },
      );
    } catch (error) {
      if (!(error instanceof Halted)) throw error;
      answer = { status: "error", text: error.message };
    }
    if (report.ended)
      return { status: checks.close(testsFile), items: marked([...found.values()]) };
    const reason = why(answer)?.trim() || "The program ended here.";
    if (report.stop(reason)) return { status: "error", items: marked([...found.values()]) };
    // It never came to a test.
    const own = marked((answer.diagnostics ?? []).filter((d) => d.severity === 1));
    if (own.length > 0) return { status: "error", items: own };
    checks.add({ name: testsFile, ok: false, message: answer.tests ?? reason });
    return { status: "error" };
  };

  return { ask, run, check };
}
