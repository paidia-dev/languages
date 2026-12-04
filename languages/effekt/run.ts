/**
 * Running the JavaScript Effekt's compiler writes for its `js-web` backend.
 * The program is a CommonJS script that assigns `module.exports = { main }`
 * and prints through `console.log`. It becomes an ES module that exports a
 * function of `(module, exports, console, load)`, imported from a `blob:`
 * URL, which the frame's `script-src` allows without `'unsafe-eval'`. The
 * function gets a console of its own, which is where the standard library's
 * `println` writes. Node.js (the conformance kit) cannot import a `blob:`
 * URL, nor `import()` from the script it runs a worker in, so there the
 * module is written to a temporary directory and imported from it through
 * the main context's loader.
 */

interface NodeModules {
  getBuiltinModule(name: string): unknown;
}

/**
 * Evaluates `program` and calls its `main`; `print` receives what it prints,
 * a line at a time, newline included. A runtime error rejects.
 */
export async function evaluate(program: string, print: (text: string) => void): Promise<void> {
  // Under the conformance kit's Node world (the framework's docs/protocol.md §3.1); never in a browser.
  const node = (globalThis as { playground?: { node?: NodeModules } }).playground?.node;
  const fs = node?.getBuiltinModule("node:fs") as typeof import("node:fs") | undefined;
  const vm = node?.getBuiltinModule("node:vm") as typeof import("node:vm") | undefined;
  const os = node?.getBuiltinModule("node:os") as typeof import("node:os") | undefined;
  const dir = fs?.mkdtempSync(`${os?.tmpdir() ?? "/tmp"}/effekt-`);

  const text = `export default function (module, exports, console, load) {\n${program}\n}\n//# sourceURL=effekt:///program.js`;
  let url: string;
  if (fs && dir) {
    fs.writeFileSync(`${dir}/program.mjs`, text);
    url = `file://${dir}/program.mjs`;
  } else url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));

  const write = (...parts: unknown[]) => print(`${parts.map(String).join(" ")}\n`);
  const console = { log: write, info: write, warn: write, error: write, debug: write };
  const load = (path: string): never => {
    throw new Error(`the program loads a module of its own: ${path}`);
  };
  try {
    const imported = (await (vm
      ? (
          vm.runInThisContext("(url) => import(url)", {
            importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
          }) as (url: string) => Promise<unknown>
        )(url)
      : import(/* @vite-ignore */ url))) as {
      default(module: unknown, exports: unknown, console: unknown, load: unknown): void;
    };
    const module = { exports: {} as { main?: () => unknown } };
    imported.default(module, module.exports, console, load);
    if (typeof module.exports.main !== "function") throw new Error("the program has no `main'");
    await module.exports.main();
  } finally {
    if (!fs) URL.revokeObjectURL(url);
    else if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}
