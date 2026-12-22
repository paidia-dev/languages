/**
 * Writes what Elpi's documentation of its builtins (`src/builtin.elpi`, as
 * `elpi -document-builtins` prints it) declares, for the editor's completion. Run by
 * modules/languages/_elpi/engine.nix:
 *
 *   node languages/elpi/builtins.ts <builtin.elpi>
 *
 * A list of `[name, kind, declaration, documentation]`.
 */
import { readFileSync } from "node:fs";

const [path] = process.argv.slice(2);
if (!path) throw new Error("usage: builtins.ts <builtin.elpi>");

const DECLARATION =
  /^\s*(?:(?:external|builtin)\s+)?(pred|func|symb|type|data|kind|typeabbrev|macro)\s+(\(?[^\s().,:|{]+(?:\.[^\s().,:|{]+)*\)?)/;

const names = new Map<string, [name: string, kind: string, declaration: string, doc: string]>();
/** The namespaces the line is in, and the comment lines right above it. */
const spaces: string[] = [];
let above: string[] = [];
const lines = readFileSync(path, "utf8").split("\n");
for (const [i, line] of lines.entries()) {
  const comment = /^%\s?(.*)$/.exec(line);
  if (comment) {
    above.push(comment[1] as string);
    continue;
  }
  const opened = /^\s*namespace\s+(\S+)\s*\{/.exec(line)?.[1];
  if (opened) spaces.push(opened);
  else if (/^\s*\}/.test(line)) spaces.pop();
  const [, kind, name] = DECLARATION.exec(line) ?? [];
  if (kind && name && /^[a-zA-Z]/.test(name) && !spaces.includes("private")) {
    // A declaration may go on to the full stop that ends a line.
    let text = "";
    for (let j = i; j < lines.length && j < i + 8; j++) {
      const code = (lines[j] as string)
        .replace(/\s%.*$/, "")
        .replace(/\s+/g, " ")
        .trim();
      text += `${text ? " " : ""}${code}`;
      if (/\.$/.test(code)) break;
    }
    const full = [...spaces, name].join(".");
    const own = /\s%\s?(.*)$/.exec(line)?.[1];
    // A heading (`-- Lists --`, `== Core ==`) documents no name.
    const doc = [...above, ...(own ? [own] : [])]
      .filter((l) => !/^\s*(?:--|==)/.test(l))
      .join("\n");
    if (!names.has(full))
      names.set(full, [full, kind, text.replace(/\s*=\s*"[^"]*"\.$/, "."), doc.trim()]);
  }
  above = [];
}
if (names.size < 200) throw new Error(`only ${names.size} names found: the format has changed`);
process.stdout.write(`${JSON.stringify([...names.values()])}\n`);
