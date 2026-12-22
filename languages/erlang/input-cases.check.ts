/**
 * What the input checks of the Erlang and Elixir packages share (input.check.ts here, and
 * ../elixir/input.check.ts): programs run with the reader's input, after hidden lines and two at
 * once, on each virtual machine of a package, under Node.js in the world the sandbox frame gives a
 * worker.
 */
import { type Produced, startPackage } from "@paidia/core/conformance";

export interface Case {
  name: string;
  text: string;
  stdin?: string;
  argv?: string[];
  /** All it prints. */
  prints: string;
}

/** Runs each program on each variant of the package `dir`; the process fails if one differs. */
export async function checkInput(dir: string, variants: number, cases: Case[]): Promise<void> {
  let failed = 0;
  for (let variant = 0; variant < variants; variant++) {
    const pkg = await startPackage(dir, { roles: ["outputs"], variant });
    for (const { name, text, prints, ...input } of cases) {
      const uri = pkg.open(text, { uri: "playground:///check/input" });
      const { status, items } = await pkg.produce(
        { output: "run", textDocument: { uri }, trigger: "run", ...input },
        { timeoutMs: 120_000 },
      );
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
      const printed = items
        .filter((i) => i.kind === "text/x-ansi")
        .map((i) => (i.data as { text: string }).text)
        .join("");
      const ok = status === "ok" && printed === prints;
      if (!ok) failed++;
      const difference = `: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(prints)}`;
      console.log(`${ok ? "ok  " : "FAIL"} ${variant} ${name}${ok ? "" : difference}`);
    }
    await pkg.close();
  }
  if (failed > 0) {
    console.log(`${failed} failed`);
    process.exit(1);
  }
}

/**
 * A document whose first two lines the page put before the reader's code (`firstLine: 2`): what
 * the program prints of its lines counts them from the reader's own first, and names the other
 * lines as another file's. Places stay the document's.
 */
export async function checkHidden(
  dir: string,
  variants: number,
  cases: {
    name: string;
    text: string;
    says: string[];
    places: [line: number, message: string][];
  }[],
): Promise<void> {
  for (let variant = 0; variant < variants; variant++) {
    const pkg = await startPackage(dir, { roles: ["outputs"], variant });
    for (const { name, text, says, places } of cases) {
      const uri = pkg.open(text);
      const { items } = await pkg.produce(
        { output: "run", textDocument: { uri }, trigger: "run", firstLine: 2 },
        { timeoutMs: 120_000 },
      );
      const printed = items.map((i) => (i.data as { text?: string }).text ?? "").join("");
      const found = items
        .filter((i) => i.kind.includes("diagnostics"))
        .flatMap((i) => i.data as { range: { start: { line: number } }; message: string }[])
        .map((d) => [d.range.start.line, d.message]);
      const missing = says.filter((s) => !printed.includes(s));
      if (missing.length > 0 || JSON.stringify(found) !== JSON.stringify(places))
        throw new Error(
          `${variant} ${name}: ${JSON.stringify(missing)} not in\n${printed}\n${JSON.stringify(found)}`,
        );
      console.log(`ok   ${variant} ${name}`);
    }
    await pkg.close();
  }
}

/** Programs that each register the process `same`, which only one of a virtual machine can. */
export interface Together {
  /** Prints `first`, waits for `ms` milliseconds, and prints `last`. */
  waits(first: string, ms: number, last: string): string;
  /** Prints `ready` and waits for a message that never comes. */
  forever: string;
}

/**
 * Two playgrounds of one page run at once, in the one worker they share: each keeps its own
 * processes, output and end, and a Stop of one leaves the other alone.
 */
export async function checkTogether(
  dir: string,
  variants: number,
  { waits, forever }: Together,
): Promise<void> {
  for (let variant = 0; variant < variants; variant++) {
    const pkg = await startPackage(dir, { roles: ["outputs"], variant });
    const run = (name: string, text: string, timeoutMs = 120_000) => {
      const uri = pkg.open(text, { uri: `playground:///${name}/main` });
      const stop = new AbortController();
      let printed = "";
      let began = () => {};
      const ready = new Promise<void>((resolve) => {
        began = resolve;
      });
      const done = pkg.produce(
        { output: "run", textDocument: { uri }, trigger: "run" },
        {
          timeoutMs,
          signal: stop.signal,
          onItems: (items) => {
            for (const i of items) printed += (i.data as { text?: string }).text ?? "";
            began();
          },
        },
      );
      done.catch(() => {});
      return { done, ready, stop, printed: () => printed };
    };
    const expect = (what: string, got: unknown, wanted: unknown) => {
      if (JSON.stringify(got) !== JSON.stringify(wanted))
        throw new Error(
          `${variant} ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`,
        );
      console.log(`ok   ${variant} ${what}`);
    };
    const said = ({ status, items }: Produced) => [
      status,
      ...items
        .map((i) => (i.data as { text?: string }).text ?? "")
        .join("")
        .split("\n"),
    ];

    // The second starts while the first waits, and ends before it: on a busy machine the wait may
    // be too short for that, so a longer one is tried.
    for (let ms = 8000; ; ms *= 2) {
      const slow = run("slow", waits("slow 1", ms, "slow 2"));
      await slow.ready;
      let waited = true;
      void slow.done.then(() => {
        waited = false;
      });
      const quick = await run("quick", waits("quick 1", 10, "quick 2")).done;
      const first = waited;
      if (!first && ms < 32_000) {
        await slow.done;
        continue;
      }
      expect("a run beside one that waits", said(quick), ["ok", "quick 1", "quick 2", ""]);
      expect("the one that waited", said(await slow.done), ["ok", "slow 1", "slow 2", ""]);
      expect("each ends by itself", first, true);
      break;
    }

    // A run left at its limit would take the worker with it, and the other run.
    const endless = run("endless", forever, 8000);
    const beside = run("beside", waits("beside 1", 12_000, "beside 2"));
    await Promise.all([endless.ready, beside.ready]);
    endless.stop.abort();
    const again = await run("endless", waits("again 1", 10, "again 2")).done;
    expect("a run after a Stop", said(again), ["ok", "again 1", "again 2", ""]);
    expect("the one beside", said(await beside.done), ["ok", "beside 1", "beside 2", ""]);
    expect("what the stopped one printed", endless.printed(), "ready\n");
    await pkg.close();
  }
}
