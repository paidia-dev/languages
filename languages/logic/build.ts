/**
 * Bundles the logic packages' server into one classic worker script
 * (`server.js`): a module worker made from a blob: URL does not start in
 * Chromium inside the frame's opaque origin. deduxit's wasm-bindgen glue
 * (`deduxit_web.js`, an ES module) is bundled into it; its module
 * (`deduxit_web_bg.wasm`) is copied beside it and loaded with `fetch`. Run by
 * modules/languages/logic.nix.
 *
 *   node languages/logic/build.ts <out-dir> <deduxit-web>
 *
 * `<deduxit-web>` is deduxit's `packages.deduxit-web`.
 */
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const [out, web] = process.argv.slice(2);
if (!out || !web) throw new Error("usage: build.ts <out-dir> <deduxit-web>");

await mkdir(out, { recursive: true });
await build({
  configFile: false,
  logLevel: "warn",
  resolve: { preserveSymlinks: true, alias: { "deduxit-web": join(web, "deduxit_web.js") } },
  plugins: [
    {
      // The glue names its module by `new URL("…_bg.wasm", import.meta.url)` when
      // it is given none, which Vite would inline as data. The server always
      // gives it one.
      name: "deduxit-without-default-module",
      transform: (code, id) =>
        id.endsWith("deduxit_web.js")
          ? code.replace(/new URL\('deduxit_web_bg\.wasm', import\.meta\.url\)/, "undefined")
          : undefined,
    },
  ],
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: true,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "src", "server.ts"),
      formats: ["iife"],
      name: "logicServer",
      fileName: () => "server.js",
    },
  },
});
await copyFile(join(web, "deduxit_web_bg.wasm"), join(out, "deduxit_web_bg.wasm"));
