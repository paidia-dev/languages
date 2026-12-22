/** Workers that a package's worker starts, from a script. */

export interface Nested {
  /** `told` gets each message, `failed` an error that nothing in the worker caught. */
  listen<T>(told: (message: T) => void, failed: (error: Error) => void): void;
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
      return {
        listen: (told, failed) => {
          worker.on("message", told).on("error", failed);
        },
        send: (message) => worker.postMessage(message),
        end: () => void worker.terminate(),
      };
    };
  }
  const url = URL.createObjectURL(script);
  return () => {
    const worker = new Worker(url);
    return {
      listen(told, failed) {
        worker.onmessage = ({ data }) => told(data);
        worker.onerror = ({ message }) => failed(new Error(message));
      },
      send: (message) => worker.postMessage(message),
      end: () => worker.terminate(),
    };
  };
}

/** Gives a Node.js worker thread what a browser's worker has of messages and events. */
const NODE_WORLD = `{
  const { parentPort } = require("node:worker_threads");
  const target = new EventTarget();
  const tell = (type, more) => target.dispatchEvent(Object.assign(new Event(type), more));
  Object.assign(globalThis, {
    addEventListener: target.addEventListener.bind(target),
    self: globalThis,
    postMessage: (message) => parentPort.postMessage(message),
    playground: { node: { getBuiltinModule: process.getBuiltinModule } },
  });
  parentPort.on("message", (data) => tell("message", { data }));
  // Node's note that the loader of ../javascript/module.ts is experimental.
  process.removeAllListeners("warning");
  process.on("unhandledRejection", (reason) => tell("unhandledrejection", { reason }));
}`;
