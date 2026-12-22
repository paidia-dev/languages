/**
 * Compiles every library of a site's Dart packages, as a run would compile them, and fails with the
 * compiler's words if one has an error: a package that the browser cannot use (it is for another
 * platform, or imports a package that is not there) stops the build and not a reader's run. Run by
 * modules/languages/dart.nix.
 *
 *   node languages/dart/engine/check.ts <compiler-dir> <platform-dir> <packages.json>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Message, place, positionAt } from "../places.ts";
import { type Packages, program, type Support } from "../sources.ts";

const [compiler, platform, given] = process.argv.slice(2);
if (!compiler || !platform || !given)
  throw new Error("usage: check.ts <compiler-dir> <platform-dir> <packages.json>");

const site = JSON.parse(readFileSync(given, "utf8")) as Packages;
const support = JSON.parse(readFileSync(join(platform, "support.json"), "utf8")) as Support;

const scope = globalThis as unknown as {
  location: { href: string };
  dartCompiler(
    platform: Uint8Array,
  ): (program: string) => Promise<{ wasm?: Uint8Array; messages: string; failure?: string }>;
};
scope.location ??= { href: "file:///" };
const { compile: load } = await import(pathToFileURL(join(compiler, "compiler.mjs")).href);
const module = await load(readFileSync(join(compiler, "compiler.wasm")));
(await module.instantiate({})).invokeMain();
const compile = scope.dartCompiler(new Uint8Array(readFileSync(join(platform, "platform.dill"))));

let failed = false;
for (const { name } of site.packages) {
  // What a program can import: not a part of another library, nor what the package keeps in `src/`.
  const libraries = Object.keys(site.files).filter(
    (path) =>
      path.startsWith(`/packages/${name}/`) &&
      !path.startsWith(`/packages/${name}/src/`) &&
      !/^part of\b/m.test(site.files[path] ?? ""),
  );
  if (libraries.length === 0) throw new Error(`The Dart package ${name} has no library in lib/`);
  const text = libraries
    .map((path, i) => `import 'package:${path.slice("/packages/".length)}' as l${i};\n`)
    .concat("void main() {}\n")
    .join("");
  const { files, main, packages } = program(text, site, support);
  const { wasm, messages, failure } = await compile(JSON.stringify({ files, main, packages }));
  if (wasm) {
    console.log(`${name}: ${libraries.length} libraries compile`);
    continue;
  }
  failed = true;
  console.error(`The Dart package ${name} cannot be used in a playground:`);
  for (const { severity, message, uri, offset = -1 } of JSON.parse(messages) as Message[]) {
    if (severity !== "error") continue;
    const source = files[uri?.slice("file://".length) ?? ""];
    const at = source !== undefined && offset >= 0 ? positionAt(source, offset) : undefined;
    const where = uri
      ? `${place({ uri, ...(at ? { line: at.line + 1, column: at.character + 1 } : {}) }, 0)}: `
      : "";
    console.error(`  ${where}${message}`);
  }
  if (failure) console.error(failure);
}
if (failed) process.exit(1);
