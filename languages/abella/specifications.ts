/**
 * Writes the specifications of Abella's own examples as JSON, by name: what a document names
 * as `Specification "stlc-weak-norm".` with no file of that name beside it. Run by
 * modules/languages/_abella/engine.nix, on the `examples` directory of Abella's source:
 *
 *   node languages/abella/specifications.ts <examples-dir>
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: specifications.ts <examples-dir>");

const specifications: Record<string, { sig: string; mod: string }> = {};
const paths = (readdirSync(dir, { recursive: true }) as string[]).filter((p) => p.endsWith(".sig"));
for (const path of paths.sort((a, b) => (basename(a) < basename(b) ? -1 : 1))) {
  const name = basename(path, ".sig");
  if (specifications[name]) throw new Error(`two specifications are named ${name}`);
  const file = join(dir, path.slice(0, -".sig".length));
  specifications[name] = {
    sig: readFileSync(`${file}.sig`, "utf8"),
    mod: readFileSync(`${file}.mod`, "utf8"),
  };
}
process.stdout.write(`${JSON.stringify(specifications)}\n`);
