/**
 * What the checks of the languages with sessions share (docs/plan.md L66): a built package whose
 * runs name a session or none, what each of them shows, and many runs whose memory is level. The
 * package runs under Node.js, in the world the sandbox frame gives a worker.
 */
import { type ProduceOptions, startPackage } from "@paidia/core/conformance";
import type { Diagnostic, ProduceParams } from "@paidia/protocol";

/** What a run may be given. */
export type Given = Partial<Omit<ProduceParams, "output" | "trigger">>;

/** What a run showed. */
export interface Shown {
  /** The answer's, or the name of the error a run that has no answer ended with. */
  status: string;
  /** What the program printed and what its values are, in order, the answers' line ends left out. */
  text: string;
  /** The kinds of the other items. */
  kinds: string[];
  diagnostics: Diagnostic[];
}

/** Starts the package in `dir`, with a variant of its workers. */
export async function startSessions(dir: string, variant = 0) {
  const pkg = await startPackage(dir, { roles: ["outputs"], variant });
  let documents = 0;
  let failed = 0;

  /**
   * Runs `code`, as the page runs a cell of `session`, or a playground without one. The first
   * `firstLine` lines are the page's own.
   */
  async function run(
    session: string | undefined,
    code: string,
    given: Given = {},
    options: ProduceOptions = {},
    firstLine = 0,
  ): Promise<Shown> {
    const uri = pkg.open(code, {
      uri: `playground:///check/${++documents}${pkg.manifest.extensions[0] ?? ""}`,
    });
    const shown: Shown = { status: "", text: "", kinds: [], diagnostics: [] };
    try {
      const { status, items } = await pkg.produce(
        {
          output: "run",
          textDocument: { uri, text: code, firstLine },
          trigger: "run",
          ...(session === undefined ? {} : { session }),
          ...given,
        },
        { timeoutMs: 60_000, ...options },
      );
      shown.status = status;
      for (const { kind, data } of items) {
        const text = (data as { text?: unknown } | null)?.text;
        if (kind === "application/vnd.playground.diagnostics+json")
          shown.diagnostics.push(...(data as Diagnostic[]));
        else if (typeof text === "string") shown.text += text;
        else shown.kinds.push(kind);
      }
    } catch (error) {
      const { name, code } = error as Error & { code?: unknown };
      shown.status = name === "PlaygroundError" ? String(code) : name;
    } finally {
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
    }
    return shown;
  }

  /** Prints how a case went, with what was found when it is wrong. */
  function expect(name: string, ok: boolean, found: unknown): void {
    if (!ok) failed++;
    console.log(ok ? `ok   ${name}` : `FAIL ${name}: ${JSON.stringify(found).slice(0, 3000)}`);
  }

  return {
    pkg,
    run,
    expect,
    /** Runs the cells in order, each `[session, code]`, and expects what the last one shows. */
    async cells(name: string, runs: [string | undefined, string][], text: string, status = "ok") {
      let shown: Shown | undefined;
      for (const [session, code] of runs) shown = await run(session, code);
      expect(name, shown?.status === status && shown.text === text, shown);
    },
    /**
     * Runs `code` 200 times, the last of which shows what `last` says, and expects the memory of the
     * process to be level. Each run holds `mb` megabytes. A collector takes its time, so what counts
     * is the least that was in use in the last 50 runs, against the least in the 50 runs that end 100
     * runs before: at most a quarter of what 100 runs hold may have been added. Where more was, it runs 100
     * times more: a collector that took more room once stays there, and a leak adds as much again.
     */
    async level(name: string, session: string | undefined, code: string, last: RegExp, mb: number) {
      const used: number[] = [];
      let shown: Shown | undefined;
      const least = (runs: number) => Math.min(...used.slice(runs / 10 - 5, runs / 10));
      const added = (runs: number) => least(runs) - least(runs - 100);
      let runs = 0;
      for (const end of [200, 300]) {
        while (runs < end) {
          shown = await run(session, code);
          if (++runs % 10 === 0) used.push(Math.round(process.memoryUsage.rss() / 2 ** 20));
        }
        if (added(runs) < (100 * mb) / 4) break;
      }
      expect(
        `${name}, ${runs} runs of ${mb} MB: ${least(runs - 100)} MB in use after ${runs - 100}, ${least(runs)} MB after ${runs}`,
        shown?.status === "ok" && last.test(shown.text) && added(runs) < (100 * mb) / 4,
        [shown, used],
      );
    },
    /** Ends the package; whether every case went as expected. */
    async close(): Promise<boolean> {
      await pkg.close();
      return failed === 0;
    },
  };
}
