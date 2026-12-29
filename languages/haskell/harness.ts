/**
 * The Haskell package's compiler worker under Node.js, in the world the
 * sandbox frame gives it (the conformance kit's host), for the package's own
 * checks (`check.ts`, `packages.check.ts`, `stop.check.ts`): programs to run, and
 * positions to ask about.
 */
import { itemsToText, type ProduceOptions, startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

export interface Run {
  status: string;
  /** What the program printed. */
  text: string;
  /** The compile errors, one per line as `line:column severity: first line of the message`. */
  diagnostics: string[];
}

export interface Harness {
  /**
   * Compile and run a program; `given` may stop it. A function is asked for them when the run is
   * sent, once the check that opening the code starts is done.
   */
  run(
    code: string,
    given?: ProduceOptions | (() => ProduceOptions),
    input?: { stdin?: string; argv?: string[] },
  ): Promise<Run>;
  /** The Compile output's text (GHC's rendered messages), and its status. */
  compile(code: string): Promise<{ status: string; text: string }>;
  /** The diagnostics GHC gives while typing, as `line:column severity: first line`. */
  typecheck(code: string): Promise<string[]>;
  /** The same diagnostics' messages, whole. */
  messages(code: string): Promise<string[]>;
  /** Hover's markdown at a position (0-based), or "". */
  hover(code: string, line: number, character: number): Promise<string>;
  /** The labels and details of the completion items at a position (0-based). */
  complete(
    code: string,
    line: number,
    character: number,
  ): Promise<{ label: string; detail?: string }[]>;
  /** How often the host had to restart the worker. */
  restarts(): number;
  terminate(): Promise<void>;
}

interface PublishedDiagnostic {
  range: { start: { line: number; character: number } };
  severity?: number;
  message: string;
}

function describe(d: PublishedDiagnostic): string {
  return `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 1 ? "error" : "warning"}: ${d.message.split("\n")[0]}`;
}

export async function openPackage(dir: string): Promise<Harness> {
  const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
  let count = 0;
  const open = (code: string) => pkg.open(code, { uri: `playground:///check/p${++count}.hs` });

  return {
    async run(code, given = {}, input = {}) {
      const uri = open(code);
      const later = typeof given === "function";
      if (later) await pkg.diagnostics(uri, { timeoutMs: 120_000 });
      const { status, items } = await pkg.produce(
        { output: "run", textDocument: { uri }, trigger: "run", ...input },
        { timeoutMs: 120_000, ...(later ? given() : given) },
      );
      const isDiagnostics = (i: Item) => i.kind === "application/vnd.playground.diagnostics+json";
      const diagnostics = items
        .filter(isDiagnostics)
        .flatMap((i) => i.data as PublishedDiagnostic[])
        .map(describe);
      return { status, text: itemsToText(items.filter((i) => !isDiagnostics(i))), diagnostics };
    },
    async compile(code) {
      const uri = open(code);
      const { status, items } = await pkg.produce(
        { output: "compile", textDocument: { uri }, trigger: "demand" },
        { timeoutMs: 120_000 },
      );
      const text = items
        .filter((i) => i.kind === "text/plain")
        .map((i) => String(i.data))
        .join("");
      return { status, text };
    },
    async typecheck(code) {
      const uri = open(code);
      return (await pkg.diagnostics(uri, { timeoutMs: 120_000 })).map(describe);
    },
    async messages(code) {
      const found = await pkg.diagnostics(open(code), { timeoutMs: 120_000 });
      return found.map(({ message }) => message);
    },
    async hover(code, line, character) {
      const uri = open(code);
      const answer = (await pkg.request(
        "textDocument/hover",
        { textDocument: { uri }, position: { line, character } },
        { timeoutMs: 120_000 },
      )) as { contents?: unknown } | null;
      const contents = answer?.contents;
      if (typeof contents === "string") return contents;
      const value = (contents as { value?: unknown } | undefined)?.value;
      return typeof value === "string" ? value : "";
    },
    async complete(code, line, character) {
      const uri = open(code);
      const answer = await pkg.request(
        "textDocument/completion",
        { textDocument: { uri }, position: { line, character } },
        { timeoutMs: 120_000 },
      );
      const items = Array.isArray(answer)
        ? answer
        : ((answer as { items?: unknown[] } | null)?.items ?? []);
      return items as { label: string; detail?: string }[];
    },
    restarts: () => pkg.restarts,
    terminate: () => pkg.close(),
  };
}
