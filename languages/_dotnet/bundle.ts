/**
 * Bundles .NET's own browser loader and runtime (`dotnet.js`, `dotnet.runtime.js` and
 * `dotnet.native.js` of Microsoft's runtime pack) into one classic script, `dotnet.js`, which
 * defines `dotnetModules`. A runtime starts once, so another one is a fresh copy of these modules: the
 * script loaded again, or in a new worker. Run by modules/languages/_dotnet/default.nix:
 *
 *   node languages/_dotnet/bundle.ts <native-dir> <out-dir>
 */
import { join } from "node:path";
import { build, type Plugin } from "vite";

const [native, out] = process.argv.slice(2);
if (!native || !out) throw new Error("usage: bundle.ts <native-dir> <out-dir>");

const ENTRY = "dotnet-entry";

/**
 * The timers a dead runtime left would call into it: they go through `later`, which `stop` ends.
 * What one throws is for `fell`: thrown on, it would end the worker.
 */
const TIMERS = `
let stopped = false;
let fell = (error) => { throw error; };
const later = (start) => (callback, ms, ...rest) => start((...given) => {
  if (stopped) return;
  try { callback(...given); } catch (error) { fell(error); }
}, ms, ...rest);
const playgroundTimeout = later(globalThis.setTimeout);
const playgroundInterval = later(globalThis.setInterval);
`;

/**
 * The loader wants `crypto.subtle`, for a cache it does not have here, and a sandboxed frame is no
 * secure context, which alone has it.
 */
const SUBTLE = /"object"\s*===?\s*typeof globalThis\.crypto\.subtle/g;
let subtle = 0;

const files: Plugin = {
  name: "dotnet",
  enforce: "pre",
  resolveId: (id) => (id.endsWith(ENTRY) ? ENTRY : undefined),
  load: (id) =>
    id === ENTRY
      ? `import * as loader from ${JSON.stringify(join(native, "dotnet.js"))};
import * as runtime from ${JSON.stringify(join(native, "dotnet.runtime.js"))};
import * as native from ${JSON.stringify(join(native, "dotnet.native.js"))};
const stop = () => { stopped = true; };
const watch = (told) => { fell = told; };
export { loader, runtime, native, stop, watch };`
      : undefined,
  transform: (code, id) =>
    id === ENTRY
      ? undefined
      : code
          // Else the bundler takes the wasm beside the modules in as text. Nothing is loaded from it.
          .replaceAll("import.meta.url", '"https://playground.invalid/dotnet.js"')
          .replace(/(?:\bglobalThis\.)?\bset(Timeout|Interval)\(/g, "playground$1(")
          .replace(SUBTLE, () => {
            subtle++;
            return "true";
          }),
};

await build({
  configFile: false,
  logLevel: "warn",
  plugins: [files],
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: "oxc",
    target: "es2022",
    rolldownOptions: { output: { intro: TIMERS } },
    lib: {
      entry: ENTRY,
      formats: ["iife"],
      name: "dotnetModules",
      fileName: () => "dotnet.js",
    },
  },
});
if (subtle !== 1) throw new Error(`dotnet.js asks for crypto.subtle in ${subtle} places, not one`);
