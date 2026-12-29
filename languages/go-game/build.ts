/**
 * Bundles the worker of the Go package into one classic script, with the npm packages that read the
 * notation and know the rules. Run by modules/languages/go-game.nix.
 *
 *   node languages/go-game/build.ts <version> <directory of the npm packages> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, packages, out] = process.argv.slice(2);
if (!version || !packages || !out)
  throw new Error("usage: build.ts <version> <packages> <out-dir>");

/** What @sabaki/sgf reads files and their encodings with: a page gives it text. */
const UNUSED = ["fs", "iconv-lite", "jschardet"];

await build({
  configFile: false,
  logLevel: "warn",
  resolve: {
    preserveSymlinks: true,
    alias: ["@sabaki/sgf", "@sabaki/go-board", "slf-parser", "doken"].map((name) => ({
      find: name,
      replacement: join(packages, name),
    })),
  },
  plugins: [
    {
      name: "unused",
      enforce: "pre",
      resolveId: (id) => (UNUSED.includes(id) ? "\0unused" : null),
      load: (id) => (id === "\0unused" ? "export {}" : null),
    },
  ],
  define: { __GO_GAME_VERSION__: JSON.stringify(version) },
  build: {
    outDir: out,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "server.ts"),
      formats: ["iife"],
      name: "go_game",
      fileName: () => "server.js",
    },
  },
});
