/**
 * Builds the Scala package's files from the fork's browser bundle (the npm package
 * `scala3-compiler-sjs-browser` as `sbt scala3-compiler-sjs/packageBrowserBundle` stages it).
 * Run by modules/languages/scala.nix:
 *
 *   node languages/scala/build.ts <out-dir> <bundle-dir> <fork-commit>
 *
 * Writes:
 *
 *   scala-compiler.js     the compiler's JavaScript (`main.js`, its `__loader.js` and the
 *                         vendored JSZip) as one ES module, which loads `scala-compiler.wasm`
 *                         by the package's path: a blob: URL has no neighbours
 *   scala-compiler.wasm   the compiler and the Scala.js linker (WasmGC)
 *   scala-compiler.json   the fork's manifest, its URLs the package's paths, the commit as `gitSha`
 *   rt.jar, scala-library.jar, scalajs-library.jar
 *                         the class path a program compiles against
 *   scala-runtime-ir.zip  the libraries' Scala.js IR, which a program is linked with
 *   scala-compiler-ir.zip the compiler's own IR, which a quoted macro is linked with
 *   lsp.js, run.js        the workers (./lsp.ts, ./run.ts), each one classic script
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { build } from "vite";

const [out, bundle, commit] = process.argv.slice(2);
if (!out || !bundle || !commit)
  throw new Error("usage: build.ts <out-dir> <bundle-dir> <fork-commit>");

interface Manifest {
  compilerModule: string;
  compilerIR: string;
  runtimeIR: string;
  jszipWrapper: string;
  compilerVersion: string;
  classpath: { path: string; url: string }[];
}
const dist = join(bundle, "dist");
const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8")) as Manifest;

/** Replaces `from` in `text` exactly once, or fails: the fork's output changed. */
function patch(text: string, from: string, to: string, what: string): string {
  const parts = text.split(from);
  if (parts.length !== 2) throw new Error(`${what}: expected one ${JSON.stringify(from)}`);
  return parts.join(to);
}

// The class path and the IR, by the names the package gives them.
const CLASSPATH: Record<string, string> = {
  "/lib/rt.jar": "rt.jar",
  "/lib/scala-lib.jar": "scala-library.jar",
  "/lib/scalajs-lib.jar": "scalajs-library.jar",
};
const classpath = manifest.classpath.map(({ path, url }) => {
  const name = CLASSPATH[path];
  if (!name) throw new Error(`manifest.json: an unknown class path entry ${path}`);
  copyFileSync(join(dist, url), join(out, name));
  return { path, url: name };
});
const compilerDir = join(dist, dirname(manifest.compilerModule));
copyFileSync(join(compilerDir, "main.wasm"), join(out, "scala-compiler.wasm"));
copyFileSync(join(dist, manifest.compilerIR), join(out, "scala-compiler-ir.zip"));
copyFileSync(join(dist, manifest.runtimeIR), join(out, "scala-runtime-ir.zip"));
const { jszipWrapper: _, ...kept } = manifest;
writeFileSync(
  join(out, "scala-compiler.json"),
  `${JSON.stringify(
    {
      ...kept,
      gitSha: commit,
      compilerModule: "scala-compiler.js",
      compilerIR: "scala-compiler-ir.zip",
      runtimeIR: "scala-runtime-ir.zip",
      classpath,
    },
    null,
    2,
  )}\n`,
);

const scratch = mkdtempSync(join(tmpdir(), "scala-workers-"));
try {
  // The compiler's module and what it imports (written anew: the store's copies are read-only),
  // its loader pointed at the package's file.
  const copy = (path: string) => {
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), readFileSync(join(dist, path)));
  };
  const vendor = dirname(manifest.jszipWrapper);
  copy(join(vendor, "jszip.global.js"));
  // JSZip's UMD build is bundled as CommonJS, so it sets no global: the wrapper takes its export,
  // and sets the global the macro runtime's linked modules read (./compiler.ts).
  writeFileSync(
    join(scratch, manifest.jszipWrapper),
    'import JSZip from "./jszip.global.js";\nglobalThis.JSZip = JSZip;\nexport default JSZip;\n',
  );
  const module = join(scratch, dirname(manifest.compilerModule));
  mkdirSync(module, { recursive: true });
  const main = join(module, "main.js");
  writeFileSync(
    main,
    patch(
      readFileSync(join(compilerDir, "main.js"), "utf8"),
      '"./main.wasm"',
      '"scala-compiler.wasm"',
      "main.js",
    ),
  );
  writeFileSync(
    join(module, "__loader.js"),
    patch(
      readFileSync(join(compilerDir, "__loader.js"), "utf8"),
      // Node's branch, for a file: URL, goes: the frame's `fetch` (and the kit's) answers the
      // package's own files by their paths.
      [
        "  const resolvedURL = new URL(wasmFileURL, import.meta.url);",
        "  if (resolvedURL.protocol === 'file:') {",
        '    const { fileURLToPath } = await import("node:url");',
        '    const { readFile } = await import("node:fs/promises");',
        "    const wasmPath = fileURLToPath(resolvedURL);",
        "    const body = await readFile(wasmPath);",
        "    return WebAssembly.instantiate(body, importsObj, options);",
        "  } else {",
      ].join("\n"),
      "  const resolvedURL = wasmFileURL;\n  {",
      "__loader.js",
    ),
  );
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: main,
        formats: ["es"],
        fileName: () => "scala-compiler.js",
      },
      rollupOptions: {
        // One file: a blob: URL has no neighbours to import.
        output: { codeSplitting: false },
        // No comment with each file's path: the scratch directory's name differs in each build.
        experimental: { attachDebugInfo: "none" },
      },
    },
  });

  for (const name of ["lsp", "run"]) {
    await build({
      configFile: false,
      resolve: {
        preserveSymlinks: true,
        alias: {
          "scala3-compiler-sjs-browser/memory-fs.js": join(bundle, "memory-fs.js"),
        },
      },
      logLevel: "warn",
      build: {
        outDir: scratch,
        emptyOutDir: false,
        minify: true,
        target: "es2022",
        lib: {
          entry: join(import.meta.dirname, `${name}.ts`),
          formats: ["iife"],
          name: `scala_${name}`,
          fileName: () => `${name}.js`,
        },
      },
    });
    copyFileSync(join(scratch, `${name}.js`), join(out, `${name}.js`));
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`${basename(bundle)}: Scala ${manifest.compilerVersion}`);
