/** For unit tests: a browser's `Worker` of a classic script at a blob: URL, as a thread of Node.js. */
import { resolveObjectURL } from "node:buffer";
import { Worker as Thread } from "node:worker_threads";

/** What such a script finds in its global scope. */
const SCOPE = `{
  const { parentPort } = require("node:worker_threads");
  globalThis.postMessage = (message) => parentPort.postMessage(message);
  parentPort.on("message", (data) => globalThis.onmessage({ data }));
}
`;

export class ThreadWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string; preventDefault(): void }) => void;
  readonly #thread: Promise<Thread>;

  constructor(url: string) {
    const script = resolveObjectURL(url)?.text() ?? Promise.reject(new Error(`nothing at ${url}`));
    this.#thread = script.then((text) => {
      const thread = new Thread(SCOPE + text, { eval: true });
      thread.on("message", (data) => this.onmessage?.({ data }));
      thread.on("error", (error) =>
        this.onerror?.({ message: `Uncaught ${error}`, preventDefault() {} }),
      );
      return thread;
    });
  }
  postMessage(message: unknown) {
    void this.#thread.then((thread) => thread.postMessage(message));
  }
  terminate() {
    void this.#thread.then((thread) => thread.terminate());
  }
}
