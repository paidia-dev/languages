/**
 * Makes the package's files of what build.clj compiled: the libraries' macros, which the compiler
 * compiles here under Node.js, and what it knows of each library. Run by
 * modules/languages/_clojurescript/engine.nix.
 *
 *   node pack.ts <build.clj's out-dir> <ClojureScript's sources> <out-dir>
 *
 * - `runtime.js` defines `cljsRuntime`, a function that makes a fresh `cljs.core` and libraries.
 *   These get the program's `console` and `setTimeout`, not the worker's.
 * - `compiler.js` defines `cljsCompiler`, a function that makes a compiler on one of those.
 * - `libraries.json` holds what the compiler knows of each namespace, as Transit.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const [built = "", sources = "", out = ""] = process.argv.slice(2);
if (out === "") throw new Error("usage: pack.ts <built> <sources> <out>");
const script = (name: string) => readFileSync(join(built, name), "utf8");
const pathOf = (namespace: string) => namespace.replaceAll(".", "/").replaceAll("-", "_");

/** The namespaces a program can use, but for the Closure library's. */
const LIBRARIES = [
  "cljs.core",
  "cljs.math",
  "cljs.pprint",
  "cljs.reader",
  "cljs.spec.alpha",
  "cljs.spec.gen.alpha",
  "cljs.spec.test.alpha",
  "cljs.test",
  "clojure.core.protocols",
  "clojure.core.reducers",
  "clojure.data",
  "clojure.datafy",
  "clojure.edn",
  "clojure.set",
  "clojure.string",
  "clojure.walk",
  "clojure.zip",
];
const WITH_MACROS = [
  "cljs.pprint",
  "cljs.spec.alpha",
  "cljs.spec.gen.alpha",
  "cljs.spec.test.alpha",
  "cljs.test",
  "clojure.template",
];
const OFFERED = [...LIBRARIES, ...["cljs.core", ...WITH_MACROS].map((name) => `${name}$macros`)];
/** Macros of the compiler's own parts: compiled into them, and no program's. */
const INTERNAL = new Set([
  "cljs.analyzer.macros",
  "cljs.env.macros",
  "cljs.reader",
  "cljs.tools.reader.reader-types",
]);

interface Build {
  repack(cache: string, libraries: string[]): string;
  macros(
    names: string[],
    libraries: string[],
    source: (name: string) => string | null,
    know: (name: string) => string | null,
    save: (name: string, code: string, cache: string) => void,
  ): void;
}

const world = vm.createContext({ console, performance, setTimeout, clearTimeout });
vm.runInContext("globalThis.self = globalThis;", world);
for (const name of ["cljs_base.js", "runtime.js", "compiler.js", "build.js"])
  vm.runInContext(script(name), world, { filename: name });
const build = vm.runInContext("page.build", world) as Build;

/** What the compiler learned of a namespace when build.clj compiled it. */
function known(name: string): string | null {
  const macros = name.endsWith("$macros");
  const path = join(built, pathOf(name));
  for (const extension of macros ? ["cljc"] : ["cljs", "cljc"])
    if (existsSync(`${path}.${extension}.cache.json`))
      return readFileSync(`${path}.${extension}.cache.json`, "utf8");
  return null;
}

const libraries: Record<string, string> = {};
for (const name of [...LIBRARIES, "cljs.core$macros"]) {
  const cache = known(name);
  if (cache === null) throw new Error(`${name} was not compiled`);
  libraries[name] = build.repack(cache, OFFERED);
}

const macros: Record<string, string> = {};
build.macros(
  WITH_MACROS,
  OFFERED,
  (name) => {
    if (INTERNAL.has(name)) return `(ns ${name})`;
    const path = join(sources, pathOf(name));
    const found = [`${path}.clj`, `${path}.cljc`].find((p) => existsSync(p));
    if (!found) throw new Error(`no macros of ${name}`);
    return readFileSync(found, "utf8");
  },
  known,
  (name, code, cache) => {
    if (INTERNAL.has(name)) return;
    macros[`${name}$macros`] = code;
    libraries[`${name}$macros`] = cache;
  },
);

mkdirSync(out, { recursive: true });
const runtime = `${script("cljs_base.js")}\n${script("runtime.js")}`;
const compiler = script("compiler.js");
// The Closure compiler keeps what a module of the Closure library does not export as variables of
// the whole script: the compiler gets those that it uses.
const names = (text: string) => new Set(text.match(/(?<![\w$.])(?:module\$|\$jscomp)[\w$]*/g));
const own = names(runtime);
const shared = [...names(compiler)].filter((name) => own.has(name));

writeFileSync(
  join(out, "runtime.js"),
  `self.cljsRuntime = function (console, setTimeout) {\n${runtime}\nreturn { roots: { cljs, clojure, goog, page }, shared: { ${shared.join(", ")} } };\n};\n`,
);
const functions = Object.entries(macros).map(
  ([name, code]) => `${JSON.stringify(name)}: function () {\n${code}\n}`,
);
writeFileSync(
  join(out, "compiler.js"),
  `self.cljsCompiler = function ({ roots: { cljs, clojure, goog, page }, shared: { ${shared.join(", ")} } }) {\n${compiler}\nreturn { compiler: page.compiler, macros: {\n${functions.join(",\n")}\n} };\n};\n`,
);
writeFileSync(join(out, "libraries.json"), JSON.stringify(libraries));
for (const name of Object.keys(macros)) console.log(name);
