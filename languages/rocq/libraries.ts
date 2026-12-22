/**
 * Compiles Rocq libraries, published ones and a site's own, for the package (docs/plan.md L61):
 *
 *   node languages/rocq/libraries.ts <given.json> <out-dir> <wasm-bin>
 *
 * The package's own Rocq compiles them (./compile.ts), from their sources (./theories.ts).
 * `libraries/<name>.pack` holds the `.vo` files by their logical names. A library with an OCaml
 * plugin stops the build: a page's Rocq loads none but its own.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { buildLibraries } from "../libraries-build.ts";
import { pack } from "../pack.ts";
import { makeTheories } from "./theories.ts";

await buildLibraries((given, [bin = ""]) =>
  makeTheories(given, {
    plugins: "which the Rocq of a page cannot load",
    compile: ({ dir, project, files }) => {
      writeFileSync(join(dir, "_CoqProject"), `${project.join("\n")}\n`);
      const compiler = join(import.meta.dirname, "compile.ts");
      try {
        execFileSync(process.execPath, [compiler, bin, dir, ...files], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "inherit"],
          maxBuffer: 1 << 28,
        });
        return undefined;
      } catch (error) {
        const said = (error as { stdout?: string }).stdout;
        if (!said) throw error;
        return said;
      }
    },
    files: (compiled) => ({ ".pack": pack(compiled) }),
  }),
);
