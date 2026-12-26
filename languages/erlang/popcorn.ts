/**
 * Erlang on the BEAM, OTP's own virtual machine, as Popcorn builds it for the web (beam.emu.mjs,
 * beam.wasm; modules/languages/_erlang/beam.nix), with OTP's library in one archive (otp.tar). Its
 * schedulers are worker threads on shared memory, so it needs an isolated frame. A request is a
 * message to a registered process, and what comes back are the messages it sends (`wasm:send`).
 */
import {
  type Answer,
  Halted,
  type Io,
  type Machine,
  type Request,
  type Stream,
} from "./machine.ts";
import { importModule, provideWorkers } from "./node.ts";
import { entries } from "./tar.ts";

/** What is used of Emscripten's module and Popcorn's additions to it. */
interface Beam {
  ENV: Record<string, string>;
  FS_mkdirTree(path: string): void;
  FS_createDataFile(
    path: string,
    name: null,
    bytes: Uint8Array,
    read: boolean,
    write: boolean,
    own: boolean,
  ): void;
  /** The memory, as long as it was when a function of the loader's last used it: threads grow it. */
  HEAPU8: Uint8Array;
  stringToNewUTF8(text: string): number;
  _malloc(size: number): number;
  _free(at: number): void;
  ccall(name: string, returns: "number", takes: string[], values: unknown[]): number;
}

/** From `playground_host.erl`: it is ready, an answer, what the program writes, or that it asks for a line. */
type Message =
  | { ready: true }
  | { answer: string }
  | { stream: Stream; bytes: string }
  | { ask: true };

const HOME = "/home/web_user";
/** The processes that take messages: the one that answers, and the one that waits for a line. */
const PROCESS = "playground";
const INPUT = "playground_input";

/**
 * One scheduler of each kind: a program's processes take turns, as on one core. `~p` shows a
 * list of characters of any script as text.
 */
const EMULATOR = ["-S", "1", "-SDcpu", "1", "-SDio", "1", "-pc", "unicode"];

/** A binary in Erlang's external term format. */
function external(bytes: Uint8Array): Uint8Array {
  const term = new Uint8Array(6 + bytes.length);
  term.set([131, 109]);
  new DataView(term.buffer).setUint32(2, bytes.length);
  term.set(bytes, 6);
  return term;
}

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** The archive, and the loader, which makes a virtual machine each time. */
let files: Promise<[ArrayBuffer, { default: (options: object) => Promise<Beam> }]> | undefined;

/**
 * Starts it with the applications of the archive that the compiler and the programs use.
 * `module` answers the requests (`playground.erl`, or another language's).
 */
export async function startBeam(applications: string[], module: string): Promise<Machine> {
  if (typeof SharedArrayBuffer === "undefined")
    throw new Error("The BEAM's threads need shared memory, which this frame does not have.");
  provideWorkers();
  files ??= Promise.all([
    fetch("otp.tar").then((r) => r.arrayBuffer()),
    importModule("beam.emu.mjs") as Promise<{ default: (options: object) => Promise<Beam> }>,
  ]);
  const [archive, { default: create }] = await files;
  const threads: Worker[] = [];
  const nobody: Io = { write: () => {} };
  let io = nobody;
  /** Who waits: for the start, then for each answer. */
  let pending: { resolve?(answer: Answer): void; reject(reason: Error): void } | undefined;
  let ended: Error | undefined;
  const end = (reason: Error) => {
    ended ??= reason;
    for (const thread of threads) thread.terminate();
    pending?.reject(ended);
    pending = undefined;
  };

  const beam = await new Promise<Beam>((resolve, reject) => {
    pending = { reject };
    let made: Beam;
    const options = {
      arguments: [
        ...EMULATOR,
        "--",
        ...["-root", "/", "-bindir", "/bin", "-progname", "erl", "-home", HOME],
        ...["-boot", "vm", "-noshell", "-noinput", "-kernel", "standard_io_encoding", "unicode"],
        ...[...applications, "playground"].flatMap((a) => ["-pa", `/lib/${a}/ebin`]),
        ...["-run", "playground_host", "start", module],
      ],
      preRun: [
        (m: Beam) => {
          made = m;
          Object.assign(m.ENV, {
            BINDIR: "/bin",
            EMU: "beam",
            HOME,
            USER: "web_user",
            LOGNAME: "web_user",
            COLUMNS: "80",
            LINES: "25",
          });
          for (const path of ["/bin", "/lib", "/etc", "/tmp", HOME]) m.FS_mkdirTree(path);
          // The files keep the bytes they are given, and a program may write to them.
          for (const { path, bytes } of entries(new Uint8Array(archive.slice(0)))) {
            m.FS_mkdirTree(`/${path.slice(0, path.lastIndexOf("/"))}`);
            m.FS_createDataFile(`/${path}`, null, bytes, true, true, true);
          }
        },
      ],
      // A path of the package, which its `fetch` answers.
      locateFile: (name: string) => name,
      print: () => {},
      printErr: () => {},
      // The program's `user` and `standard_error`, which are the virtual machine's own.
      onTtyChunk: (fd: number, bytes: Uint8Array) =>
        io.write(fd === 1 ? "stdout" : "stderr", bytes),
      onBeamMessage: (envelope: string) => {
        const { type, data } = JSON.parse(envelope) as { type: string; data?: Message };
        if (type !== "vm_message" || data === undefined) return;
        if ("bytes" in data) io.write(data.stream, bytesOf(data.bytes));
        else if ("ready" in data) resolve(made);
        else if ("ask" in data)
          io.input?.().then(
            (line) => send(JSON.stringify(line), INPUT),
            () => {},
          );
        else if ("answer" in data) {
          io = nobody;
          pending?.resolve?.(JSON.parse(data.answer) as Answer);
          pending = undefined;
        }
      },
      onExit: (code: number) => end(new Halted(code)),
      onAbort: (reason: unknown) => end(new Halted(`The BEAM stopped: ${String(reason)}`)),
      onError: (reason: string) => end(new Halted(`The BEAM stopped: ${reason}`)),
    };
    // It makes all its threads before it first waits for anything.
    const scope = globalThis as { Worker: typeof Worker };
    const { Worker: Thread } = scope;
    scope.Worker = class extends Thread {
      constructor(...given: ConstructorParameters<typeof Worker>) {
        super(...given);
        threads.push(this);
        // The loader's own handler throws, which ends this worker, and with it every playground's
        // runs. A thread that crashes ends its virtual machine alone.
        const crashed = (event: ErrorEvent) => {
          event.preventDefault();
          end(new Halted(`The BEAM stopped: ${event.message.replace(/^Uncaught /, "")}`));
        };
        this.onerror = crashed;
        Object.defineProperty(this, "onerror", { get: () => crashed, set() {} });
      }
    };
    create(options).catch(end);
    scope.Worker = Thread;
  });

  const send = (message: string, process = PROCESS) => {
    if (ended !== undefined) return;
    const term = external(new TextEncoder().encode(message));
    const at = beam._malloc(term.length);
    // This renews `HEAPU8`. As an array for `ccall` the text would have to fit the stack.
    beam._free(beam.stringToNewUTF8(""));
    beam.HEAPU8.set(term, at);
    const byName = 0;
    const status = beam.ccall(
      "sendVmMessage",
      "number",
      ["number", "string", "number", "number", "number"],
      [byName, process, process.length, at, term.length],
    );
    beam._free(at);
    if (status !== 0) end(new Halted(`The BEAM took no message (${status}).`));
  };

  return {
    ask(request: Request, given = nobody): Promise<Answer> {
      return new Promise<Answer>((resolve, reject) => {
        io = given;
        pending = { resolve, reject };
        if (ended !== undefined) end(ended);
        send(JSON.stringify(request));
      });
    },
    end() {
      io = nobody;
      end(new Error("The BEAM was ended."));
    },
    light: false,
  };
}
