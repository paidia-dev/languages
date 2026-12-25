/**
 * Runs one compiled program in a .NET runtime (./host/Host.cs is the part inside it), and passes on
 * what it prints as it prints it.
 */
import { endedWith } from "../ended.ts";
import { gatherPrints, type Printed } from "../gather.ts";
import { ABORTED, died } from "./messages.ts";
import { type Files, startRuntime } from "./runtime.ts";

export interface Job {
  /** The runtime, and every assembly the program needs, itself as `Program.dll`. */
  files: Files;
  symbols: Uint8Array;
  argv: string[];
  input: string;
}

export interface Ended {
  code: number;
  /** What it wrote on standard error, the last of it. */
  errors: string;
}

/** What a run says: what the program prints, what is said of it, and how it ended or could not run. */
export type Said = { printed: Printed[] } | { note: string } | { failed: string } | Ended;

interface Exports {
  Playground: { Host: { Run(argv: string[], input: Uint8Array, symbols: Uint8Array): void } };
}

/** How much of standard error is kept, in characters. */
const KEPT = 64 * 1024;

/** The line with which the runtime itself begins to say why it ends. .NET's own has a small `e`. */
const LAST_WORDS = "Unhandled Exception:\n";

/** Decodes a stream of bytes, some at a time. */
function decoded(show: (text: string) => void) {
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const bytes = new Uint8Array(8192);
  let length = 0;
  const send = (stream: boolean) => {
    const text = decoder.decode(bytes.subarray(0, length), { stream });
    length = 0;
    if (text !== "") show(text);
  };
  return {
    byte: (byte: number) => {
      bytes[length++] = byte;
      if (byte === 10 || length === bytes.length) send(true);
    },
    send,
  };
}

export async function runProgram(job: Job, say: (said: Said) => void): Promise<Ended> {
  let errors = "";
  let over: number | undefined;
  let willing = false;
  /** What may be the runtime's last words, until the end says whose they are. */
  let held = "";

  const prints = gatherPrints((printed) => say({ printed }));
  const print = (stream: Printed["stream"], text: string) => {
    if (stream === "stderr") errors = (errors + text).slice(-KEPT);
    prints.print(stream, text);
  };
  // What the runtime still writes when the program is over is not the program's.
  const stdout = decoded((text) => {
    if (over === undefined) print("stdout", text);
  });
  const stderr = decoded((text) => {
    if (over !== undefined) return;
    if (held !== "" || text === LAST_WORDS) held += text;
    else print("stderr", text);
  });
  const flush = (stream = true) => {
    stdout.send(stream);
    stderr.send(stream);
    prints.flush();
  };
  const note = (note: string) => {
    flush();
    say({ note });
  };

  const runtime = await startRuntime(job.files, {
    main: "Program.dll",
    // A run is one call to its end, which tells.
    fell: () => undefined,
    stdout: stdout.byte,
    // Not yet a whole line of standard output, but written before this.
    stderr: (byte) => {
      stdout.send(true);
      stderr.byte(byte);
    },
  });
  runtime.setModuleImports("playground", {
    flush: () => flush(),
    note,
    leaving: () => {
      willing = true;
    },
    over: (code: number) => {
      flush(false);
      over = code;
    },
  });
  const { Playground } = (await runtime.getAssemblyExports("Playground.dll")) as Exports;
  let code = 0;
  try {
    Playground.Host.Run(job.argv, new TextEncoder().encode(job.input), job.symbols);
  } catch (error) {
    flush(false);
    if (willing || over !== undefined) {
      code = (error as { status?: number }).status ?? 1;
    } else {
      code = ABORTED;
      note(died(error, held, runtime.memory()));
      held = "";
    }
  } finally {
    runtime.stop();
  }
  flush(false);
  if (held !== "") print("stderr", held);
  // As a shell sees it: the last eight bits.
  const ended = (over ?? code) & 0xff;
  if (ended !== 0 && ended !== ABORTED) note(`${endedWith(ended)}\n`);
  prints.flush();
  return { code: ended, errors };
}
