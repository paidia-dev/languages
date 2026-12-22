/**
 * TypeScript 7's `tsc.wasm` run as its own language server, `tsc --lsp --stdio`, in a worker:
 * a WASI preview 1 process whose standard input waits by suspending (JSPI,
 * `WebAssembly.Suspending`) rather than blocking, so the worker stays free to receive the
 * host's messages while the server waits for one.
 *
 * - **The system.** `@bjorn3/browser_wasi_shim` (the Koka and Agda workers' too, fetched by
 *   modules/languages/koka.nix and typed by languages/koka/shim.d.ts) gives the process its arguments, clocks,
 *   random numbers and an in-memory file system, read-only in effect: a preopened `/` with the
 *   files given (the tsconfig and the declarations). TypeScript's libraries are inside
 *   `tsc.wasm`.
 * - **Standard input** is the frames the worker writes (`write`): `fd_read` on it suspends
 *   until there are bytes. **`poll_oneoff`** waits for its clock or for standard input by
 *   suspending too; the shim's own spins.
 * - **Standard output** is the server's frames, given to `read` as they complete; standard
 *   error goes to the console.
 *
 * Without JSPI (`WebAssembly.Suspending`) there is no server: the package's other variant runs.
 */
import {
  ConsoleStdout,
  Directory,
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
} from "@bjorn3/browser_wasi_shim";
import { encodeFrame, FrameDecoder } from "@paidia/protocol";

/** WASI preview 1's values that `poll_oneoff` and `fd_read` use. */
const defs = {
  ERRNO_SUCCESS: 0,
  ERRNO_INVAL: 28,
  CLOCKID_REALTIME: 0,
  EVENTTYPE_CLOCK: 0,
  EVENTTYPE_FD_READ: 1,
  SUBCLOCKFLAGS_SUBSCRIPTION_CLOCK_ABSTIME: 1,
};

/** The largest message the server may send: the host's own cap. */
const MAX_BYTES = 16 * 1024 * 1024;

interface Jspi {
  Suspending: new (f: (...args: never[]) => unknown) => unknown;
  promising: (f: unknown) => () => Promise<unknown>;
}

export interface Server {
  /** Sends a message to the server. */
  write(message: string): void;
  /** Settles when the process ends: with its exit code, or rejected if it trapped. */
  readonly ended: Promise<number>;
}

/** The files, by path under `/`, as the shim's tree of directories. */
function tree(files: Iterable<readonly [path: string, text: string]>) {
  const encoder = new TextEncoder();
  const root = new Map<string, File | Directory>();
  for (const [path, text] of files) {
    const names = path.split("/").filter(Boolean);
    const file = names.pop();
    let folder = root;
    for (const name of names) {
      const next = folder.get(name);
      if (next instanceof Directory) folder = next.contents as typeof folder;
      else {
        const contents: typeof folder = new Map();
        folder.set(name, new Directory(contents));
        folder = contents;
      }
    }
    if (file !== undefined) folder.set(file, new File(encoder.encode(text)));
  }
  return root;
}

/** Whether this engine can suspend WebAssembly on a promise. */
export const hasJspi = (): boolean =>
  typeof (WebAssembly as unknown as Partial<Jspi>).Suspending === "function";

/**
 * Starts `tsc --lsp --stdio` from `module` (`tsc.wasm`), with `files` (path under `/` → text)
 * as its file system. `read` gets each message it sends.
 */
export function startServer(
  module: WebAssembly.Module,
  files: Iterable<readonly [path: string, text: string]>,
  read: (message: string) => void,
): Server {
  const jspi = WebAssembly as unknown as Jspi;
  const root = tree(files);

  // Standard input: the bytes not read yet, and the reader waiting for more.
  let input = new Uint8Array(0);
  let waiting: (() => void) | undefined;
  const arrived = () => new Promise<void>((resolve) => (waiting = resolve));

  const decoder = new FrameDecoder(MAX_BYTES);
  const stdout = new ConsoleStdout((bytes) => {
    for (const message of decoder.push(bytes)) read(message);
  });
  const stderr = ConsoleStdout.lineBuffered((line) => console.warn(`tsc: ${line}`));
  const fds = [new OpenFile(new File([])), stdout, stderr, new PreopenDirectory("/", root)];
  const system = new WASI(["tsc", "--lsp", "--stdio"], [], fds, { debug: false });
  const imports = system.wasiImport as Record<string, (...args: never[]) => unknown>;

  let instance: WebAssembly.Instance;
  const memory = () => (instance.exports["memory"] as WebAssembly.Memory).buffer;

  /** Copies standard input into the iovecs at `iovs`; answers the count. */
  const take = (iovs: number, count: number): number => {
    const view = new DataView(memory());
    let total = 0;
    for (let i = 0; i < count && input.length > 0; i++) {
      const at = view.getUint32(iovs + i * 8, true);
      const length = Math.min(view.getUint32(iovs + i * 8 + 4, true), input.length);
      new Uint8Array(memory(), at, length).set(input.subarray(0, length));
      input = input.subarray(length);
      total += length;
    }
    return total;
  };

  const fdRead = imports["fd_read"] as (
    fd: number,
    iovs: number,
    n: number,
    read: number,
  ) => number;
  imports["fd_read"] = new jspi.Suspending(
    (fd: number, iovs: number, count: number, read: number): number | Promise<number> => {
      if (fd !== 0) return fdRead(fd, iovs, count, read);
      const answer = () => {
        new DataView(memory()).setUint32(read, take(iovs, count), true);
        return defs.ERRNO_SUCCESS;
      };
      return input.length > 0 ? answer() : arrived().then(answer);
    },
  ) as (...args: never[]) => unknown;

  imports["poll_oneoff"] = new jspi.Suspending(
    async (subscriptions: number, events: number, count: number, written: number) => {
      // A clock subscription waits for its time, a read of standard input for bytes: the
      // first to come is the one event answered. Go's scheduler asks no more of it.
      let view = new DataView(memory());
      let delay = Number.POSITIVE_INFINITY;
      let clock = -1;
      let reader = -1;
      for (let i = 0; i < count; i++) {
        const at = subscriptions + i * 48;
        const type = view.getUint8(at + 8);
        if (type === defs.EVENTTYPE_CLOCK) {
          const id = view.getUint32(at + 16, true);
          const timeout = Number(view.getBigUint64(at + 24, true)) / 1e6;
          const absolute =
            (view.getUint16(at + 40, true) & defs.SUBCLOCKFLAGS_SUBSCRIPTION_CLOCK_ABSTIME) !== 0;
          const now = id === defs.CLOCKID_REALTIME ? Date.now() : performance.now();
          const ms = absolute ? timeout - now : timeout;
          if (ms < delay) [delay, clock] = [ms, at];
        } else if (type === defs.EVENTTYPE_FD_READ && view.getUint32(at + 16, true) === 0)
          reader = at;
      }
      let fired = reader >= 0 && input.length > 0 ? reader : clock;
      if (fired === clock && !(delay <= 0)) {
        const waits: Promise<number>[] = [];
        if (clock >= 0)
          waits.push(
            new Promise((resolve) => setTimeout(() => resolve(clock), Math.max(0, delay))),
          );
        if (reader >= 0) waits.push(arrived().then(() => reader));
        if (waits.length === 0) return defs.ERRNO_INVAL;
        fired = await Promise.race(waits);
      }
      view = new DataView(memory());
      new Uint8Array(memory(), events, 32).fill(0);
      view.setBigUint64(events, view.getBigUint64(fired, true), true);
      const type = view.getUint8(fired + 8);
      view.setUint8(events + 10, type);
      if (type === defs.EVENTTYPE_FD_READ)
        view.setBigUint64(events + 16, BigInt(input.length), true);
      view.setUint32(written, 1, true);
      return defs.ERRNO_SUCCESS;
    },
  ) as (...args: never[]) => unknown;

  instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: imports,
  } as WebAssembly.Imports);
  // What the shim's `start` would set: its functions read the memory through it.
  (system as unknown as { inst: WebAssembly.Instance }).inst = instance;
  const start = jspi.promising(instance.exports["_start"]);
  const ended = start().then(
    () => 0,
    (error: unknown) => {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "number") return code;
      throw error;
    },
  );

  return {
    write: (message) => {
      const frame = encodeFrame(message);
      const next = new Uint8Array(input.length + frame.length);
      next.set(input);
      next.set(frame, input.length);
      input = next;
      const wake = waiting;
      waiting = undefined;
      wake?.();
    },
    ended,
  };
}
