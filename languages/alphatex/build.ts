/**
 * Builds what the package `alphatex` has of its own: its two workers (`lsp.js`, `run.js`), each one classic
 * script, and alphaTab's grammar as a file. alphaTab itself is not in the workers: both load the package's
 * `alphatab.js`, alphaTab's own file as it is, so a page fetches it once. Run by
 * modules/languages/alphatex.nix, which puts the libraries into `node_modules` beside this file.
 *
 *   node languages/alphatex/build.ts <version> <out-dir>
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { model } from "@coderline/alphatab";
import { build } from "vite";
import type { Letters } from "./draw.ts";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");
mkdirSync(out, { recursive: true });

/** The outlines of the letters that alphaTab draws with (draw.ts), from its music font. */
const letters: Letters = {};
const font = fileURLToPath(import.meta.resolve("@coderline/alphatab/font/Bravura.svg"));
const codes = Object.values(model.MusicFontSymbol).filter((v) => typeof v === "number" && v > 32);
for (const [letter] of readFileSync(font, "utf8").matchAll(/<glyph\b[^>]*>/g)) {
  const told = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(letter)?.[1] ?? "";
  const code = Number.parseInt(/^&#x(\w+);$/.exec(told("unicode"))?.[1] ?? "", 16);
  if (codes.includes(code)) letters[code] = [Number(told("horiz-adv-x")), told("d")];
}
if (Object.keys(letters).length < new Set(codes).size)
  throw new Error("alphaTab draws with a letter that its font does not have");

/** Bundles `<name>.ts`. */
const bundle = (name: string, format: "iife" | "es", outDir: string) =>
  build({
    configFile: false,
    logLevel: "warn",
    define: { __VERSION__: JSON.stringify(version), __LETTERS__: JSON.stringify(letters) },
    build: {
      outDir,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: [format],
        name: `alphatex_${name}`,
        fileName: () => `${name}.js`,
      },
      rolldownOptions: {
        external: ["@coderline/alphatab"],
        output: {
          globals: { "@coderline/alphatab": "alphaTab" },
          ...(format === "iife" ? { banner: 'importScripts("alphatab.js");' } : {}),
        },
      },
    },
  });

await bundle("lsp", "iife", out);
await bundle("run", "iife", out);

// Beside this file, where the libraries are found.
await bundle("grammar", "es", import.meta.dirname);
const built = join(import.meta.dirname, "grammar.js");
const { textMateGrammar } = await import(pathToFileURL(built).href);
writeFileSync(join(out, "alphatex.tmLanguage.json"), JSON.stringify(textMateGrammar));
rmSync(built);
