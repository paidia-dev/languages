/**
 * Bundles the two workers of the package `github-actions`, each into one classic script (`lsp.js`, `run.js`),
 * with GitHub's libraries in them. Run by modules/languages/github-actions.nix, which puts those into
 * `node_modules` beside this file.
 *
 *   node languages/github-actions/build.ts <GitHub's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

const offline = join(import.meta.dirname, "offline.ts");

for (const name of ["lsp", "run"]) {
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: { alias: { "@octokit/rest": offline, "@octokit/request-error": offline } },
    define: { __VERSION__: JSON.stringify(version) },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `github_actions_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
