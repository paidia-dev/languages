/**
 * Bundles the workers of the HTML and CSS packages, each into one classic script with everything it
 * imports: a worker's files are only what the package lists, so it cannot import its neighbours. For
 * each of the two the language server, `<id>.lsp.js`, and the outputs, `<id>.page.js`, and the licences
 * of what is in them, `<id>.NOTICE.txt`. Run by modules/languages/html.nix.
 *
 *   node languages/html/build.ts <out-dir> <config.json>
 *
 * `config.json` is `{ "<id>": { "version", "outputs" } }`, as in the manifests.
 *
 * What the build changes:
 * - The language services' data, `webCustomData.js`, becomes empty, and facts.ts the finished facts, so
 *   that none of the data's descriptions is in a worker (webdata.ts). Some of the same sentences stand
 *   in the CSS service's `builtinData.js`, beside the values that it completes: those become empty.
 * - html-validate gets ajv.ts for Ajv, which evaluates code, and nothing for what prints reports.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { build, type Plugin } from "vite";
import type { CSSDataV1 } from "vscode-css-languageservice";
import type { HTMLDataV1 } from "vscode-html-languageservice";
import { noticesOf } from "./notices.ts";
import { leanCss, leanHtml } from "./webdata.ts";

const [out, config] = process.argv.slice(2);
if (!out || !config) throw new Error("usage: build.ts <out-dir> <config.json>");
const languages: Record<string, { version: string; outputs: unknown }> = JSON.parse(
  readFileSync(config, "utf8"),
);

const require = createRequire(import.meta.url);
const {
  cssData,
}: { cssData: CSSDataV1 } = require("vscode-css-languageservice/lib/umd/data/webCustomData.js");
const {
  htmlData,
}: {
  htmlData: HTMLDataV1;
} = require("vscode-html-languageservice/lib/umd/languageFacts/data/webCustomData.js");

const builtin: Record<
  string,
  unknown
> = require("vscode-css-languageservice/lib/umd/languageFacts/builtinData.js");
/** The service's lists of values, each without its sentence. */
const builtinData = Object.entries(builtin)
  .filter(([name]) => name !== "__esModule")
  .map(([name, values]) => {
    const bare = JSON.stringify(values, (_, value) =>
      typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, typeof v === "string" ? "" : v]),
          )
        : value,
    );
    return `export const ${name} = ${bare};`;
  })
  .join("\n");

const facts: Plugin = {
  name: "facts",
  enforce: "pre",
  load(id) {
    if (/\/webCustomData\.js$/.test(id))
      return "export const cssData = { version: 1.1 }; export const htmlData = { version: 1.1 };";
    if (/\/languageFacts\/builtinData\.js$/.test(id)) return builtinData;
    if (id === join(import.meta.dirname, "facts.ts"))
      return `export const CSS_FACTS = /* @__PURE__ */ JSON.parse(${JSON.stringify(JSON.stringify(leanCss(cssData)))});
export const HTML_FACTS = /* @__PURE__ */ JSON.parse(${JSON.stringify(JSON.stringify(leanHtml(htmlData)))});`;
    return null;
  },
};

const unused = join(import.meta.dirname, "unused.ts");
for (const [id, { version, outputs }] of Object.entries(languages)) {
  const modules = new Set<string>();
  for (const worker of ["lsp", "page"]) {
    const built = await build({
      configFile: false,
      logLevel: "warn",
      plugins: [facts],
      define: { VERSION: JSON.stringify(version), OUTPUTS: JSON.stringify(outputs) },
      resolve: {
        preserveSymlinks: true,
        alias: {
          ajv: join(import.meta.dirname, "ajv.ts"),
          "@sidvind/better-ajv-errors": unused,
          "@html-validate/stylish": unused,
        },
      },
      build: {
        outDir: out,
        emptyOutDir: false,
        minify: true,
        target: "es2022",
        lib: {
          entry: join(import.meta.dirname, `${id}.${worker}.ts`),
          formats: ["iife"],
          name: `${id}_${worker}`,
          fileName: () => `${id}.${worker}.js`,
        },
      },
    });
    for (const { output } of [built].flat() as { output: { moduleIds?: string[] }[] }[])
      for (const { moduleIds } of output) for (const module of moduleIds ?? []) modules.add(module);
  }
  writeFileSync(
    join(out, `${id}.NOTICE.txt`),
    noticesOf(modules, join(import.meta.dirname, "../..")),
  );
}
