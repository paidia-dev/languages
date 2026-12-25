/** Workers that a package's worker starts, from a script. */

export interface Nested {
  /**
   * `told` gets each message; `failed`, once, the words of an error that nothing in the worker
   * caught, also of an earlier one. They are empty of a worker that the browser did not start.
   */
  listen<T>(told: (message: T) => void, failed: (message: string) => void): void;
  send(message: unknown): void;
  end(): void;
}

/**
 * What starts a worker of `script`, a classic one from a blob: URL: the frame's policy allows no
 * other, and Chromium starts no module worker from one in the frame.
 */
export async function nested(script: Blob): Promise<() => Nested> {
  const { getBuiltinModule } =
    (
      globalThis as {
        playground?: { node?: { getBuiltinModule: typeof process.getBuiltinModule } };
      }
    ).playground?.node ?? {};
  // The conformance kit runs a package under Node.js (the framework's docs/protocol.md §3.1).
  if (getBuiltinModule) {
    const { Worker } = getBuiltinModule("node:worker_threads");
    const text = `${NODE_WORLD}\n${await script.text()}`;
    return () => {
      const worker = new Worker(text, { eval: true });
      const failure = firstOf();
      worker.on("error", ({ message }) => failure.is(message));
      return {
        listen(told, failed) {
          worker.on("message", told);
          failure.goesTo(failed);
        },
        send: (message) => worker.postMessage(message),
        end: () => void worker.terminate(),
      };
    };
  }
  const url = URL.createObjectURL(script);
  return () => {
    const failure = firstOf();
    let worker: Worker | undefined;
    try {
      worker = new Worker(url);
      worker.onerror = ({ message }) => failure.is(message ?? "");
    } catch {
      // Some browsers refuse at once, others by an event.
      failure.is("");
    }
    return {
      listen(told, failed) {
        if (worker) worker.onmessage = ({ data }) => told(data);
        failure.goesTo(failed);
      },
      send: (message) => worker?.postMessage(message),
      end: () => worker?.terminate(),
    };
  };
}

/** Keeps a worker's first failure for who asks later: it may come before a run has the worker. */
function firstOf() {
  let is: (message: string) => void = () => {};
  const first = new Promise<string>((resolve) => {
    is = resolve;
  });
  return { is, goesTo: (failed: (message: string) => void) => void first.then(failed) };
}

/** Gives a Node.js worker thread what a browser's worker has: messages, events and an address. */
const NODE_WORLD = `{
  const { parentPort } = require("node:worker_threads");
  const target = new EventTarget();
  const tell = (type, more) => target.dispatchEvent(Object.assign(new Event(type), more));
  Object.assign(globalThis, {
    addEventListener: target.addEventListener.bind(target),
    self: globalThis,
    // As in the kit's own worker: a loader looks for its directory there.
    location: new URL("blob:null/worker"),
    postMessage: (message) => parentPort.postMessage(message),
    playground: { node: { getBuiltinModule: process.getBuiltinModule } },
  });
  parentPort.on("message", (data) => tell("message", { data }));
  // Node's note that the loader of javascript/module.ts is experimental.
  process.removeAllListeners("warning");
  process.on("unhandledRejection", (reason) => tell("unhandledrejection", { reason }));
}`;
