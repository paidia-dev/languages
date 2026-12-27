/** The licences of the npm packages that are in a bundle, from the paths of its modules. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** What `.claude/rules/licences.md` allows, as far as these packages use it. */
const ALLOWED = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "CC0-1.0"]);

/** Packages whose files hold another's: css-tree's data is made of mdn-data. */
const WITHIN: Readonly<Record<string, readonly string[]>> = {
  "css-tree": ["mdn-data", "source-map-js"],
};

/** A package that ships without its text, and one of the same authors that has the same. */
const SAME: Readonly<Record<string, string>> = { "@vscode/l10n": "vscode-css-languageservice" };

const packageOf = (module: string): string | undefined =>
  /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(module)?.[1];

/** One text with each package's name, version, licence and the files that say it. */
export function noticesOf(modules: Iterable<string>, root: string): string {
  const names = new Set([...modules].flatMap((module) => packageOf(module) ?? []));
  // The framework's own come with the licence of the package that holds the worker.
  for (const name of names) if (name.startsWith("@paidia/")) names.delete(name);
  for (const name of [...names]) for (const inner of WITHIN[name] ?? []) names.add(inner);
  return [...names]
    .sort()
    .map((name) => {
      const dir = join(root, "node_modules", name);
      const { version, license } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        version: string;
        license: string;
      };
      if (!ALLOWED.has(license))
        throw new Error(`${name}: the licence ${license} is not known here`);
      const from = join(root, "node_modules", SAME[name] ?? name);
      const files = readdirSync(from).filter((file) =>
        /^(licen[cs]e|third-?party-?notices)/i.test(file),
      );
      if (files.length === 0) throw new Error(`${name}: no licence text`);
      const texts = files.map((file) => readFileSync(join(from, file), "utf8").trim());
      return `${name} ${version} (${license})\n\n${texts.join("\n\n")}\n`;
    })
    .join(`\n${"=".repeat(78)}\n\n`);
}
