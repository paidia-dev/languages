/**
 * What the checks of clingo's, MiniZinc's and Nix's runs share: a built package whose run worker is
 * started, documents of any text, and a line for each case.
 */
import { type ProduceOptions, startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

/** What an output shows at its end, by kind. */
export interface Shown {
  status: string;
  printed: string;
  plain: string;
  tables: { columns: string[]; rows: unknown[][] }[];
  code: string;
}

/** What the reader gives a run. */
export interface Given {
  stdin?: string;
  argv?: string[];
  /** How many lines of the text are the page's own, before the reader's. */
  firstLine?: number;
  /** The files beside the code. */
  files?: { name: string; text: string }[];
}

function show(status: string, all: Item[]): Shown {
  // An item with the `id` of an earlier one takes its place.
  const items = all.filter((i, at) => !i.id || !all.slice(at + 1).some((j) => j.id === i.id));
  const of = (kind: string) => items.filter((i) => i.kind === kind).map((i) => i.data);
  const text = (kind: string) =>
    of(kind)
      .map((d) => (d as { text: string }).text)
      .join("");
  return {
    status,
    printed: text("text/x-ansi"),
    plain: of("text/plain").join(""),
    tables: of("application/vnd.playground.table+json") as Shown["tables"],
    code: text("application/vnd.playground.code+json"),
  };
}

/** Starts the package in `dir`; its documents end in `extension`. */
export async function startRuns(dir: string, extension: string) {
  const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
  let documents = 0;
  let failed = 0;

  const open = (
    text: string,
    uri = `playground:///check/${++documents}${extension}`,
    { files = [], firstLine = 0 }: Given = {},
  ) => {
    const codeStart = text.split("\n", firstLine).reduce((sum, line) => sum + line.length + 1, 0);
    return pkg.open(text, { uri, context: { firstLine, codeStart, afterLength: 0, files } });
  };

  async function produce(
    uri: string,
    output: string,
    { files: _, firstLine: _lines, ...given }: Given = {},
    options: ProduceOptions = {},
  ): Promise<Shown> {
    const { status, items } = await pkg.produce(
      { output, textDocument: { uri }, trigger: "run", ...given },
      { timeoutMs: 120_000, ...options },
    );
    return show(status, items);
  }

  /** Prints how a case went, with what was found when it is wrong. */
  function report(name: string, ok: boolean, began: number, found: unknown): void {
    if (!ok) failed++;
    const rest = ok ? "" : `: ${JSON.stringify(found).slice(0, 1500)}`;
    console.log(
      `${ok ? "ok  " : "FAIL"} ${name} (${Math.round(performance.now() - began)} ms)${rest}`,
    );
  }

  return {
    open,
    produce,
    report,
    /** Runs `text` for each of `outputs`, and asks whether what they show is `right`. */
    async expect(
      name: string,
      text: string,
      outputs: string[],
      given: Given,
      right: (...shown: Shown[]) => boolean,
    ): Promise<void> {
      const began = performance.now();
      const uri = open(text, undefined, given);
      const shown: Shown[] = [];
      for (const output of outputs) shown.push(await produce(uri, output, given));
      report(name, right(...shown), began, shown);
    },
    /**
     * Runs three documents at once and stops the endless one. The others must give their own
     * answers, and `again` must run in its place.
     */
    async together(
      endless: { text: string; given?: Given },
      others: [string, string, Given, (shown: Shown) => boolean][],
      again: { text: string; right: (shown: Shown) => boolean },
    ): Promise<void> {
      const began = performance.now();
      const stop = new AbortController();
      const uri = open(endless.text);
      setTimeout(() => stop.abort(), 1500);
      const [stopped, ...shown] = await Promise.all([
        produce(uri, "run", endless.given, { signal: stop.signal }).catch(
          (error: Error) => error.name,
        ),
        ...others.map(([text, output, given]) => produce(open(text), output, given)),
      ]);
      report(
        "several documents at once, one of them stopped: it ends, the others give their own answers",
        stopped === "AbortError" &&
          others.every(([, , , right], i) => right(shown[i] as Shown)) &&
          performance.now() - began < 20_000,
        began,
        [stopped, shown],
      );
      const later = performance.now();
      open(again.text, uri);
      const next = await produce(uri, "run");
      report("the document that was stopped runs again", again.right(next), later, next);
    },
    /** Ends the package and the check. */
    async close(): Promise<never> {
      await pkg.close();
      process.exit(failed === 0 ? 0 : 1);
    },
  };
}
