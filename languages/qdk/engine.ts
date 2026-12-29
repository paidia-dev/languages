/**
 * Microsoft's Quantum Development Kit in WebAssembly, as both workers use it: a new instance for each run,
 * the program as the kit takes it, and its errors as items.
 */
import type { Item, Range } from "@paidia/protocol";
import type { TextDocument } from "@paidia/worker";
import type { Failure, Program } from "qsharp-lang/lib/web/qsc_wasm.js";
import { ending } from "../ended.ts";

export type Kit = typeof import("qsharp-lang/lib/web/qsc_wasm.js");
/** A new instance. Its random numbers are the same each time, but for the `seed` 0. */
export type Start = (seed: number) => Kit;
/** How long a program should take at most, in ms: well below the host's limit (modules/languages/qdk.nix). */
export const TIME = 12_000;

/** The kit's glue (build.ts), which finds the browser's functions in `scope`. */
declare const makeKit: (scope: object) => Kit;

export const SEVERITY = { error: 1, warning: 2, info: 3, hint: 4 } as const;

export async function loadKit(): Promise<Start> {
  const module = await WebAssembly.compileStreaming(fetch("qsc_wasm_bg.wasm"));
  return (seed) => {
    let next = seed;
    // The kit has no seed of its own: it takes one of 32 bytes from the browser, once in an instance.
    const getRandomValues = (bytes: Uint8Array) =>
      bytes.fill(0).set(new Uint8Array(Uint32Array.of(next++).buffer));
    const scope =
      seed === 0
        ? globalThis
        : Object.create(globalThis, { crypto: { value: { getRandomValues } } });
    const kit = makeKit(scope);
    kit.initSync({ module });
    return kit;
  };
}

/** The reader's file. The kit names a Q# namespace after it, and says it in a call stack. */
export const fileOf = ({ languageId }: TextDocument) =>
  languageId === "qsharp" ? "main.qs" : "main.qasm";

/** `text` in place of the document's; the `profile` of a real machine is what a circuit can show. */
export const programOf = (
  document: TextDocument,
  text = document.text,
  profile: Program["profile"] = "unrestricted",
): Program => ({
  packageGraphSources: {
    root: { sources: [[fileOf(document), text]], languageFeatures: [], dependencies: {} },
    packages: {},
    hasManifest: false,
  },
  profile,
  projectType: document.languageId,
});

/**
 * Where the reader's code is at fault: the place of the error or, for one in the kit's library or in the
 * tests after the code, of the call that led there, to the end of its line.
 */
function placeOf({ document, diagnostic, stack }: Failure, of: TextDocument): Range | undefined {
  const [file, lines] = [fileOf(of), of.text.split("\n")];
  if (document === file && diagnostic.range.start.line < lines.length) return diagnostic.range;
  for (const [, at] of (stack ?? "").matchAll(/ in ([^\n]+)$/gm)) {
    const [, line, character] = at?.startsWith(`${file}:`)
      ? at.split(":").map((n) => Number(n) - 1)
      : [];
    const end = lines[line ?? -1]?.trimEnd().length;
    if (line === undefined || character === undefined || end === undefined) continue;
    return { start: { line, character }, end: { line, character: Math.max(end, character) } };
  }
  return undefined;
}

/** Whether the program ran: an error of the compiler has no call stack. */
export const ran = (failures: Failure[]) => failures.every((failure) => failure.stack);

/** An error's words, without the kit's own first ones. */
export const messageOf = ({ diagnostic }: Failure) =>
  diagnostic.message.replace(/^runtime error: (program failed: )?/, "");

/** The errors at their places, and in words where there is none. */
export function errorItems(failures: Failure[], document: TextDocument): Item[] {
  // The kit makes an operation of an OpenQASM program, whose parameters are the inputs, and says of Q# that
  // it has none to start with.
  const wordsOf = (failure: Failure) =>
    document.languageId === "openqasm" && /^entry point not found/.test(messageOf(failure))
      ? "The program declares an `input`, and nothing here gives it a value."
      : messageOf(failure);
  const placed = failures.map((failure) => ({ failure, range: placeOf(failure, document) }));
  const diagnostics = placed.flatMap(({ failure, range }) =>
    range
      ? [
          {
            range,
            severity: SEVERITY[failure.diagnostic.severity],
            source: "qdk",
            message: wordsOf(failure),
          },
        ]
      : [],
  );
  return [
    ...placed.filter((p) => !p.range).map((p) => ending(`${wordsOf(p.failure)}\n`)),
    ...(diagnostics.length > 0
      ? [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }]
      : []),
  ];
}

/** What a program does while it runs. */
export type Event =
  | { type: "Message"; message: string }
  | { type: "DumpMachine"; state: Record<string, [number, number]> }
  | { type: "Matrix"; matrix: [number, number][][] }
  | { type: "Result"; success: true; result: string }
  | { type: "Result"; success: false; result: { errors: Failure[] } };

/** Runs the program, or `entry` of it, `shots` times: each gives a `Result`, and one that does not compile a single one. */
export function run(
  kit: Kit,
  program: Program,
  told: (event: Event) => void,
  { shots = 1, noise = 0, entry = "" } = {},
): void {
  let failed = false;
  const hear = (json: string) => {
    const event = JSON.parse(json) as Event;
    failed ||= event.type === "Result" && !event.success;
    told(event);
  };
  const chance = noise / 3;
  try {
    kit.runWithNoise(program, entry, hear, shots, [chance, chance, chance], 0);
  } catch (error) {
    // The kit has told why already.
    if (!failed) throw error;
  }
}

/** The errors of one run. */
export function failuresOf(kit: Kit, program: Program): Failure[] {
  const failures: Failure[] = [];
  run(kit, program, (event) => {
    if (event.type === "Result" && !event.success) failures.push(...event.result.errors);
  });
  return failures;
}

/** What a function of the kit threw: its errors as JSON. Anything else is a fault of the kit. */
export function thrown(error: unknown): Failure[] {
  if (typeof error !== "string" || !error.startsWith("[")) throw error;
  return JSON.parse(error) as Failure[];
}
