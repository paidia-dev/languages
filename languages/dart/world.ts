/** What Dart's compiled code finds in a worker. */
import support from "dart-support";

/**
 * Gives Dart the address it asks for (`Uri.base`): the directory a program runs in, as on a
 * computer, and not the worker's own.
 */
export const setBase = (): void =>
  void Object.defineProperty(globalThis, "location", {
    value: { href: "file:///" },
    configurable: true,
  });

/**
 * Throws a sentence for the reader if the browser cannot run what dart2wasm makes. The variant's
 * probes ask for WebAssembly's garbage collection and exceptions; the compiler's own test also for
 * its JavaScript strings.
 */
export function checkBrowser(): void {
  if (!support)
    throw new Error(
      "Dart needs a newer browser: this one lacks the WebAssembly features that Dart's compiler uses (JavaScript string builtins).",
    );
}
