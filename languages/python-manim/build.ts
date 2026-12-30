/**
 * Bundles the renderer of films (`./render.ts`) into one module, `renderers/film.js`, with ManimGX's
 * player in it: a renderer's frame can fetch nothing. Run by modules/languages/python-manim.nix.
 *
 *   node languages/python-manim/build.ts <player.js> <player.wasm> <font.ttf> <out-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { constants, deflateSync } from "node:zlib";
import { build } from "vite";

const [glue, module, font, out] = process.argv.slice(2);
if (!glue || !module || !font || !out)
  throw new Error("usage: build.ts <player.js> <player.wasm> <font.ttf> <out-dir>");

const deflated = deflateSync(await readFile(module), { level: constants.Z_BEST_COMPRESSION });
const text = (bytes: Buffer) => JSON.stringify(bytes.toString("base64"));
const held: Record<string, string> = {
  "manimgx-player": await readFile(glue, "utf8"),
  "manimgx-player/held": `export const MODULE = ${text(deflated)};
export const FONT = ${text(await readFile(font))};
`,
};

await build({
  configFile: false,
  resolve: { preserveSymlinks: true },
  logLevel: "warn",
  plugins: [
    {
      name: "manimgx-player",
      resolveId: (id) => (Object.hasOwn(held, id) ? `\0${id}` : undefined),
      load: (id) => held[id.slice(1)],
    },
  ],
  build: {
    outDir: join(out, "renderers"),
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "render.ts"),
      formats: ["es"],
      fileName: () => "film.js",
    },
  },
});
