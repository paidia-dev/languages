/**
 * Prepares the standard library for the Gleam package, at build time, under
 * Node.js (modules/languages/gleam.nix):
 *
 *   node languages/gleam/stdlib.ts <glue.js> <module.wasm> <gleam_stdlib-dir> <out-dir>
 *
 * Writes two files:
 *   stdlib.json  every `.gleam` source of the library, by path below `src/`: what
 *                the workers analyse once at start, to check programs against.
 *   stdlib.mjs   the library as JavaScript, one ES module: Gleam's own compiler
 *                (the WebAssembly module the workers use) compiles each module,
 *                the library's hand-written `.mjs` files join them, and the
 *                bundler resolves them, cycles included. It exports each module's
 *                namespace as `m_<module>` (`m_gleam_list`), and the prelude as
 *                `m_prelude`; the run worker's `import` of a program is pointed at
 *                these (run.ts).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { build } from "vite";

const [gluePath, wasmPath, libraryDir, out] = process.argv.slice(2);
if (!gluePath || !wasmPath || !libraryDir || !out)
  throw new Error("usage: stdlib.ts <glue.js> <module.wasm> <gleam_stdlib-dir> <out-dir>");

const files = (dir: string, extension: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(extension))
    .map((e) => join(e.parentPath, e.name))
    .sort();

interface Compiler {
  prelude(): string;
  load_stdlib(sources: string, codegen: boolean): string;
}
const wasm_bindgen = new Function(
  `${readFileSync(gluePath, "utf8")}\nreturn wasm_bindgen;`,
)() as ((init: { module_or_path: Uint8Array }) => Promise<unknown>) & Compiler;
await wasm_bindgen({ module_or_path: readFileSync(wasmPath) });

const src = join(libraryDir, "src");
const sources: Record<string, string> = {};
for (const path of files(src, ".gleam")) sources[relative(src, path)] = readFileSync(path, "utf8");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "stdlib.json"), JSON.stringify(sources));

const generated = JSON.parse(wasm_bindgen.load_stdlib(JSON.stringify(sources), true)) as Record<
  string,
  string
>;

// The layout `gleam build` gives: the library's package directory beside the prelude.
const scratch = mkdtempSync(join(tmpdir(), "gleam-stdlib-"));
try {
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), text);
  };
  write("prelude.mjs", wasm_bindgen.prelude());
  write("gleam_stdlib/gleam.mjs", 'export * from "../prelude.mjs";\n');
  for (const [path, text] of Object.entries(generated)) write(`gleam_stdlib/${path}`, text);
  // The hand-written files the generated modules call (`@external(javascript, …)`).
  for (const path of files(src, ".mjs"))
    write(`gleam_stdlib/${relative(src, path)}`, readFileSync(path, "utf8"));

  const exportName = (module: string) => `m_${module.replace(/\W/g, "_")}`;
  const entry = [
    'export * as m_prelude from "./prelude.mjs";',
    ...Object.keys(generated).map(
      (path) =>
        `export * as ${exportName(path.replace(/\.mjs$/, ""))} from "./gleam_stdlib/${path}";`,
    ),
    "",
  ].join("\n");
  write("entry.mjs", entry);

  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: `${scratch}/dist`,
      emptyOutDir: true,
      minify: false,
      target: "es2022",
      lib: { entry: join(scratch, "entry.mjs"), formats: ["es"], fileName: () => "stdlib.mjs" },
    },
  });
  writeFileSync(join(out, "stdlib.mjs"), readFileSync(join(scratch, "dist/stdlib.mjs")));
  console.log(`gleam stdlib: ${Object.keys(generated).length} modules`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
