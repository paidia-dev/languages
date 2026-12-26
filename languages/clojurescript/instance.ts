/**
 * One `cljs.core` with its libraries, and the global object that code compiled for it sees as
 * `js/globalThis`. The compiler has one, and so has each program, in a worker of its own.
 *
 * Compiled code names its namespaces and the browser's functions alike as global variables
 * (`cljs.user.area`, `Math.sqrt`). It is loaded as a module whose one function has a parameter for
 * each name of the worker's global scope and each of the instance's: what the instance does not
 * have, such as `postMessage`, is undefined to it.
 */
import { importModule } from "../javascript/module.ts";

/** A top-level form, compiled (engine/src/page/compiler.cljs). */
export interface Unit {
  /** The body of a function that gives the form's value; none for one that only opens a namespace. */
  code?: string;
  /** The namespace the form opens, as JavaScript spells it; of a macro, where it is defined. */
  namespace?: string;
  file?: string;
  line?: number;
  column?: number;
  /** What the form defines: `cljs.user/area`. */
  name?: string | null;
  /** The namespace and the name of each `deftest` in it, as JavaScript spells them. */
  tests?: [namespace: string, name: string][];
  /** The compiler's own, of where the code comes from. */
  places?: unknown;
}

/** What engine/src/page/runtime.cljs exports. */
export interface Runtime {
  prepare(out: (text: string) => void, err: (text: string) => void, argv: string[]): void;
  show(value: unknown): string | null;
  printed(value: unknown): unknown;
  describe(error: unknown): { message: string; data?: string | null };
  cause(error: unknown): unknown;
  /** Runs tests, what `deftest`s defined. `fixtures` gives what a namespace has under a name. */
  judge(
    tests: unknown[],
    fixtures: (namespace: string, name: string) => unknown,
    begin: (name: string) => void,
    judged: (failures: Failed[]) => void,
    done: () => void,
  ): void;
}

/** Why a test failed: an assertion's two values, or the error that something threw. */
export interface Failed {
  message: string;
  expected?: string;
  got?: string;
  error?: unknown;
}

/** What reaches nothing of the worker. */
const PLAIN = [
  ...["AbortController", "AbortSignal", "AggregateError", "Array", "ArrayBuffer", "Atomics"],
  ...["BigInt", "BigInt64Array", "BigUint64Array", "Blob", "Boolean", "DOMException", "DataView"],
  ...["Date", "Error", "EvalError", "Event", "EventTarget", "FinalizationRegistry"],
  ...["Float32Array", "Float64Array", "Function", "Int16Array", "Int32Array", "Int8Array", "Intl"],
  ...["Iterator", "JSON", "Map", "Math", "Number", "Object", "Promise", "Proxy", "RangeError"],
  ...["ReferenceError", "Reflect", "RegExp", "Set", "String", "Symbol", "SyntaxError"],
  ...["TextDecoder", "TextEncoder", "TypeError", "URIError", "URL", "URLSearchParams"],
  ...["Uint16Array", "Uint32Array", "Uint8Array", "Uint8ClampedArray", "WeakMap", "WeakRef"],
  ...["WeakSet", "crypto", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent"],
  ...["isFinite", "isNaN", "parseFloat", "parseInt", "performance"],
];
/** The same, but for the global object they must be called on. */
const BOUND = ["atob", "btoa", "structuredClone"];

const scope = globalThis as unknown as Record<string, unknown>;

/** The names of the worker's global scope that a parameter can hide. */
const HIDDEN = new Set<string>();
for (let object: object | null = globalThis; object; object = Object.getPrototypeOf(object))
  for (const name of Object.getOwnPropertyNames(object))
    if (/^[A-Za-z_$][\w$]*$/.test(name)) HIDDEN.add(name);
for (const name of ["arguments", "constructor", "eval", "undefined", "Infinity", "NaN"])
  HIDDEN.delete(name);

function globals(given: Record<string, unknown>): Record<string, unknown> {
  const global: Record<string, unknown> = {};
  for (const name of PLAIN) if (name in scope) global[name] = scope[name];
  for (const name of BOUND)
    if (name in scope) global[name] = (scope[name] as () => unknown).bind(globalThis);
  // Some code asks the Closure library's COMPILED whether it is in a build or in development.
  return Object.assign(global, given, { COMPILED: true, globalThis: global, self: global });
}

/** JavaScript's own types as they were before any instance: ClojureScript writes on them. */
const untouched = PLAIN.flatMap((name) => {
  const type = scope[name] as { prototype?: object } | undefined;
  return [type, type?.prototype].flatMap((object) =>
    Object(object) === object
      ? [{ object: object as object, own: Object.getOwnPropertyDescriptors(object as object) }]
      : [],
  );
});

/** Puts JavaScript's own types back as they were. An instance made before is of no more use. */
export function putBack(): void {
  for (const { object, own } of untouched) {
    for (const key of Reflect.ownKeys(object))
      if (!Object.hasOwn(own, key)) Reflect.deleteProperty(object, key);
    for (const key of Reflect.ownKeys(own))
      Reflect.defineProperty(object, key, Reflect.get(own, key) as PropertyDescriptor);
  }
}

/** Units loaded: a function for each that has code, and where each one's text is in the module. */
export interface Loaded {
  units: Unit[];
  functions: (() => unknown)[];
  /** The places in these units that an error's stack names, the innermost first; both count from 0. */
  trace(error: unknown): { unit: Unit; line: number; column: number }[];
}

export type Instance = ReturnType<typeof newInstance>;

/** What `cljsRuntime` of runtime.js gives (engine/pack.ts). */
export interface Made {
  /** The objects that hold every namespace: `cljs`, `clojure`, `goog`, `page`. */
  roots: Record<string, unknown> & { page: { runtime: Runtime } };
  /** For the compiler alone. */
  shared: Record<string, unknown>;
}

/** `given` is what is the program's own of its global object, such as `console`. */
export function newInstance(given: Record<string, unknown>) {
  const global = globals(given);
  const made = (scope["cljsRuntime"] as (this: unknown, ...given: unknown[]) => Made).call(
    global,
    given["console"],
    given["setTimeout"],
  );
  const { roots } = made;
  Object.assign(global, roots);
  const owned = new Set(Object.keys(roots));

  /** Makes the object of a namespace, as `goog.provide` does. */
  const enter = (namespace: string): void => {
    const [root = "", ...parts] = namespace.split(".");
    if (!owned.has(root)) {
      owned.add(root);
      global[root] = {};
    }
    let object = global[root] as Record<string, unknown>;
    for (const part of parts) {
      object[part] ??= {};
      object = object[part] as Record<string, unknown>;
    }
  };
  // Where a program that names no namespace is.
  enter("cljs.user");

  return {
    global,
    made,
    runtime: roots.page.runtime,
    enter,

    async load(units: Unit[]): Promise<Loaded> {
      const coded = units.filter((u) => u.code !== undefined);
      const names = [...new Set([...Object.keys(global), ...HIDDEN])];
      let text = `export default (${names.join(", ")}) => [\n`;
      let line = 1;
      const starts: number[] = [];
      for (const { code = "" } of coded) {
        starts.push(line + 1);
        const part = `function () {\n${code}\n},\n`;
        line += part.split("\n").length - 1;
        text += part;
      }
      const { module, url } = await importModule(`${text}];\n`);
      const make = (module as { default: (...given: unknown[]) => (() => unknown)[] }).default;
      const lines = text.split("\n");

      return {
        units: coded,
        functions: make(...names.map((n) => global[n])),
        trace(error) {
          const stack = (error as { stack?: unknown } | null | undefined)?.stack;
          if (typeof stack !== "string") return [];
          const places: ReturnType<Loaded["trace"]> = [];
          for (const [, rest = ""] of stack.split(url).entries()) {
            const [, l, c] = /^:(\d+):(\d+)/.exec(rest) ?? [];
            if (l === undefined) continue;
            const at = Number(l) - 1;
            // Where the compiler wraps an expression in a function and calls it: no call of the program's.
            if (lines[at]?.startsWith("})()")) continue;
            const index = starts.findLastIndex((start) => start <= at);
            const unit = coded[index];
            if (unit) places.push({ unit, line: at - (starts[index] ?? 0), column: Number(c) - 1 });
          }
          return places;
        },
      };
    },
  };
}
