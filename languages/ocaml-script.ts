/**
 * Loads a script built by js_of_ocaml or wasm_of_ocaml in a worker that may load it again.
 *
 * The runtime of such a script listens for the worker's errors, and is never told to stop: each
 * program loaded would keep its memory for as long as the worker lives. Here it does not listen.
 * What a program throws while it is called reaches the caller all the same.
 */
type Listen = (type: string, ...rest: unknown[]) => void;

export async function loadOcaml<T>(script: string, ready: Promise<T>): Promise<T> {
  const scope = globalThis as unknown as {
    addEventListener: Listen;
    importScripts(...urls: string[]): void;
  };
  const own = Object.getOwnPropertyDescriptor(scope, "addEventListener");
  const listen = scope.addEventListener;
  const value: Listen = (type, ...rest) => {
    if (type !== "error") listen.call(scope, type, ...rest);
  };
  Object.defineProperty(scope, "addEventListener", { configurable: true, writable: true, value });
  try {
    scope.importScripts(script);
    return await ready;
  } finally {
    if (own) Object.defineProperty(scope, "addEventListener", own);
    else Reflect.deleteProperty(scope, "addEventListener");
  }
}
