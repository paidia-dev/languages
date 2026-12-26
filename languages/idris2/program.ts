/**
 * A run of the reader's program: Chez Scheme (./chez.ts) compiles what the Idris compiler wrote
 * and runs it, once, on files in memory of its own. What it prints is handed on as it prints.
 */
import { endedWith } from "../ended.ts";
import { isFull, startChez } from "./chez.ts";
import type { Parts } from "./parts.ts";

export type Stream = "stdout" | "stderr";

/** What a program sends: text it printed, or its end. */
export type Report =
  | { stream: Stream; text: string }
  /** It read its input, which is at its end. */
  | "at end"
  | { end: "ok" | "error"; crash?: string };

export interface Program extends Parts {
  /** `scheme.boot`, Chez Scheme's compiler. */
  scheme: Uint8Array;
  /** The program, in Scheme. */
  text: Uint8Array;
  stdin: string;
  argv: string[];
}

/** The program ended before its `main` returned; `reason` is empty if it asked for that. */
class Ended extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

const end = (reason: string) => {
  throw new Ended(reason);
};

/** What Chez Scheme says when it refuses, in words for a reader of Idris. */
function refusal(why: string): string {
  const missing = /no entry for "?([^"\s]+)"?/.exec(why)?.[1];
  return missing === undefined
    ? why
    : `ERROR: The program calls the C function ${missing}, which is not in this page`;
}

/** What an exit status says, of which a system keeps the last eight bits. */
const ended = (status: number): string => ((status & 255) === 0 ? "" : endedWith(status & 255));

/** Why the program ended without a word of Chez Scheme, in words for a reader of Idris. */
function broken(error: unknown): string {
  // What Emscripten throws where C ends the process, as Chez Scheme does after SIGINT.
  const status = (error as { status?: number } | null)?.status;
  if (status !== undefined) return ended(status);
  const why = String(error);
  // C's `abort`, also by a signal.
  if (why.includes("Aborted()")) return "The program was aborted.";
  // WebAssembly checks the types of each call; Chromium, Firefox and Safari have their own words.
  if (/signature|indirect call|call_indirect/i.test(why))
    return "ERROR: The program calls a C function with other types than the function has";
  if (/\btable\b/i.test(why) && /grow/i.test(why))
    return "ERROR: The program gives a C function one of its own to call, which this page cannot do";
  return `The browser ended the program: ${why}`;
}

/** Runs a program; `report` gets what it prints, then its end, once. */
export async function run(program: Program, report: (report: Report) => void): Promise<void> {
  const { wasm, petite, page, scheme, text, stdin, argv } = program;
  const streams = { 1: "stdout", 2: "stderr" } as const;
  const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
  const print = (stream: 1 | 2, bytes?: Uint8Array) => {
    const text = decoders[stream].decode(bytes, { stream: bytes !== undefined });
    if (text !== "") report({ stream: streams[stream], text });
  };
  /** The last words on the error output, where Chez Scheme writes why it gives up. */
  let last = "";
  let reason = "";
  let told = false;
  try {
    const chez = await startChez({
      wasm,
      page,
      boots: { "petite.boot": petite, "scheme.boot": scheme },
      environment: {
        HOME: "/home/reader",
        PWD: "/home/reader",
        USER: "reader",
        LOGNAME: "reader",
        LANG: "C.UTF-8",
        PATH: "",
        // Emscripten's own.
        _: undefined,
      },
      input: new TextEncoder().encode(stdin),
      atEnd() {
        if (!told) report("at end");
        told = true;
      },
      write(stream, bytes) {
        if (stream === 2) last = (last + new TextDecoder().decode(bytes)).slice(-200);
        print(stream, bytes);
      },
      events: {
        reply() {},
        exit: (status) => end(ended(status)),
        crash: end,
        error: (why) => end(refusal(why)),
        cannot: (what) => end(`ERROR: The program ${what}, which a page in a browser cannot do`),
      },
    });
    chez.files.mkdirTree("/home/reader");
    chez.files.chdir("/home/reader");
    chez.files.writeFile("/program.ss", text);
    for (const argument of ["program", ...argv]) chez.call("page-argument", argument);
    chez.call("page-run", "/program.ss");
  } catch (error) {
    reason =
      error instanceof Ended
        ? error.reason
        : isFull(last)
          ? "The program's memory is full: a page gives it 1 GB."
          : broken(error);
  }
  print(1);
  print(2);
  report(reason === "" ? { end: "ok" } : { end: "error", crash: reason });
}
