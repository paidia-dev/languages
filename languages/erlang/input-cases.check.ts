/**
 * What the input checks of the Erlang and Elixir packages share (input.check.ts here, and
 * ../elixir/input.check.ts): programs run with the reader's input, after hidden lines, two at once,
 * and many times in a row, on each virtual machine of a package, under Node.js in the world the
 * sandbox frame gives a worker.
 */
import { readFileSync } from "node:fs";
import { type Produced, startPackage } from "@paidia/core/conformance";

export interface Case {
  name: string;
  /** The one virtual machine it is for: its place in the manifest. */
  variant?: number;
  text: string;
  /** `run` by default; a listing's text counts as printed. */
  output?: string;
  stdin?: string;
  /** What the reader answers, a line for each question; then the input ends. */
  answers?: string[];
  argv?: string[];
  /** All it prints, or what that matches, or its parts, in any order. */
  prints: string | RegExp | string[];
  /** What the message of its first diagnostic matches. */
  says?: RegExp;
  /** The stream all of it comes on, where that is checked. */
  stream?: "stdout" | "stderr";
  /**
   * How long it may take, in milliseconds: some times what it takes where time grows with the size of
   * the input or the output, and a part of what it takes where it grows with the square.
   */
  withinMs?: number;
  /** `ok` by default. */
  status?: Produced["status"];
}

/** Runs each program on each variant of the package `dir`; the process fails if one differs. */
export async function checkInput(dir: string, variants: number, cases: Case[]): Promise<void> {
  let failed = 0;
  for (let variant = 0; variant < variants; variant++) {
    const usual = await startPackage(dir, { roles: ["outputs"], variant });
    for (const one of cases) {
      const {
        name,
        variant: only,
        text,
        output = "run",
        prints,
        says,
        stream,
        withinMs = Infinity,
        status: wanted = "ok",
        answers,
        ...input
      } = one;
      if (only !== undefined && only !== variant) continue;
      const pkg = answers
        ? await startPackage(dir, { roles: ["outputs"], variant, features: { input: answers } })
        : usual;
      const uri = pkg.open(text, { uri: "playground:///check/input" });
      const began = performance.now();
      const { status, items } = await pkg.produce(
        { output, textDocument: { uri }, trigger: "run", ...input },
        { timeoutMs: 120_000 },
      );
      const took = Math.round(performance.now() - began);
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
      if (pkg !== usual) await pkg.close();
      const printed = items
        .filter((i) => !i.kind.includes("diagnostics"))
        .map((i) => (i.data as { text: string }).text)
        .join("");
      const right =
        typeof prints === "string"
          ? printed === prints
          : Array.isArray(prints)
            ? prints.every((p) => printed.includes(p))
            : prints.test(printed);
      const found = items.filter((i) => i.kind.includes("diagnostics")).flatMap((i) => i.data);
      const message = (found[0] as { message: string } | undefined)?.message ?? "";
      const elsewhere = items.filter(
        ({ data }) => stream && (data as { stream?: string }).stream !== stream,
      );
      const ok =
        status === wanted &&
        right &&
        elsewhere.length === 0 &&
        took < withinMs &&
        (says === undefined || says.test(message));
      if (!ok) failed++;
      const said = prints instanceof RegExp ? prints : JSON.stringify(prints);
      const difference = `, ${took} ms, ${elsewhere.length} items on another stream: ${status} ${JSON.stringify(printed).slice(-4000)}, wanted ${wanted} ${said}; ${message}`;
      console.log(`${ok ? "ok  " : "FAIL"} ${variant} ${name}${ok ? "" : difference}`);
    }
    await usual.close();
  }
  if (failed > 0) {
    console.log(`${failed} failed`);
    process.exit(1);
  }
}

/**
 * A document whose first two lines the page put before the reader's code (`firstLine` 2): what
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
        { output: "run", textDocument: { uri, text, firstLine: 2 }, trigger: "run" },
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
  /** By what they do: they print something, and then do it without an end and never wait. */
  busy: Record<string, string>;
}

/**
 * Two playgrounds of one page run at once, in the one worker they share: each keeps its own
 * processes, output and end, and a Stop of one, whatever it does, leaves the other alone and the
 * worker free.
 */
export async function checkTogether(
  dir: string,
  variants: number,
  { waits, forever, busy }: Together,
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

    // More of them than a page's playgrounds have virtual machines: each ends at its Stop, also
    // one that has taken memory for a second, and what is pressed next need not wait for that.
    for (const [does, text] of Object.entries(busy)) {
      const calm = run("calm", waits("calm 1", 3000, "calm 2"));
      const one = run("busy", text);
      await Promise.all([calm.ready, one.ready]);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      one.stop.abort();
      const next = await run("busy", waits("next 1", 10, "next 2"), 20_000).done;
      expect(`a run after a Stop of one that ${does}`, said(next), ["ok", "next 1", "next 2", ""]);
      expect("the one beside", said(await calm.done), ["ok", "calm 1", "calm 2", ""]);
    }
    await pkg.close();
  }
}

/**
 * The editor's checks go on after a text that takes all the memory of their virtual machine,
 * which is marked with what the machine said.
 */
export async function checkEditor(dir: string, variants: number): Promise<void> {
  // 4096 times a string of 50,000 characters, each a cell of a list: 1.6 GB.
  const bomb = `-define(S, "${"x".repeat(50_000)}").
-define(A(X), [X, X, X, X, X, X, X, X]).
main() -> ?A(?A(?A(?A(?S)))).
`;
  for (let variant = 0; variant < variants; variant++) {
    const pkg = await startPackage(dir, { roles: ["lsp"], variant });
    const found: string[] = [];
    for (const text of [bomb, "main() -> X.\n"]) {
      const uri = pkg.open(text, { uri: "playground:///check/editor" });
      const diagnostics = (await pkg.diagnostics(uri, { timeoutMs: 300_000 })) as {
        message: string;
      }[];
      found.push(diagnostics.map((d) => d.message).join("; "));
    }
    const ok = /memory/.test(found[0] ?? "") && found[1] === "variable 'X' is unbound";
    console.log(`${ok ? "ok  " : "FAIL"} ${variant} the editor after a text that ends its machine`);
    if (!ok) console.log(JSON.stringify(found));
    if (!ok) process.exitCode = 1;
    await pkg.close();
  }
}

/** The address space this process holds, in GB. Only Linux says it: elsewhere the check passes. */
function addressSpace(): number {
  if (process.platform !== "linux") return 0;
  const [, kB] = /VmSize:\s*(\d+)/.exec(readFileSync("/proc/self/status", "utf8")) ?? [];
  return Math.round(Number(kB) / 1e6);
}

/**
 * Runs a program `runs` times in one worker: none of their virtual machines may stay. One that does
 * holds at least 8 GB of the address space, whatever it uses: Chromium has room for 125.
 */
export async function checkMemory(
  dir: string,
  variant: number,
  runs: number,
  text: string,
): Promise<void> {
  const pkg = await startPackage(dir, { roles: ["outputs"], variant });
  const uri = pkg.open(text, { uri: "playground:///check/memory" });
  let first = 0;
  let most = 0;
  for (let i = 0; i < runs; i++) {
    const { status } = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    if (status !== "ok") throw new Error(`run ${i} of ${runs} ended with ${status}`);
    if (i === 5) first = addressSpace();
    if (i >= 5) most = Math.max(most, addressSpace());
  }
  await pkg.close();
  const ok = most - first < 100;
  const said = `${runs} runs in a row: ${first} GB of addresses after 5, ${most} GB at most`;
  console.log(`${ok ? "ok  " : "FAIL"} ${variant} ${said}`);
  if (!ok) process.exit(1);
}
