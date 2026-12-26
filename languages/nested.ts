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
export function nested(script: Blob): () => Nested {
  const url = URL.createObjectURL(script);
  return () => {
    const failure = firstOf();
    let worker: Worker | undefined;
    try {
      worker = new Worker(url);
      worker.onerror = (event) => {
        // It is told here; it is no failure of the worker that started this one.
        event.preventDefault();
        failure.is(event.message ?? "");
      };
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
