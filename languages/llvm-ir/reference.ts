/**
 * Writes what the editor says of LLVM IR's words, from LLVM's own language reference
 * (llvm/docs/LangRef.md, Apache-2.0 with LLVM's exception), run by modules/languages/llvm-ir.nix:
 *
 *   node languages/llvm-ir/reference.ts <LangRef.md> <out.json>
 *
 * Of an instruction its syntax, overview and the start of its semantics; of an intrinsic function
 * its first declaration and its overview; of an attribute, a linkage or a flag its first
 * paragraphs. The text is the reference's, without its markup.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export interface Entry {
  syntax: string;
  text: string;
}
export interface Reference {
  instructions: Record<string, Entry>;
  /** By the name up to its types: "llvm.memcpy". */
  intrinsics: Record<string, Entry>;
  /** Attributes, linkages, calling conventions and flags. */
  words: Record<string, string>;
}

/** The reference's Markdown (MyST) as plain Markdown. */
export const plain = (text: string) =>
  text
    .replace(/\{(?:ref|doc)\}`([^`<]*?)\s*(?:<[^`]*>)?`/g, "$1")
    .replace(/\{sup\}`([^`]*)`/g, "^$1")
    .replace(/\{\w+\}`([^`]*)`/g, "$1")
    .replace(/(['"])(`[^`]*`)\1/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

/** The paragraphs of a text, each on one line; a list or a code block stays as it is. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) =>
      /^\s*(?:```|[-*] |\d+\. )/m.test(p) ? p.trim() : p.trim().replace(/\s*\n\s*/g, " "),
    )
    .filter((p) => p !== "");

/** The first paragraphs, at most `most` characters of them, up to the first that is no prose. */
export function start(text: string, most: number): string {
  const taken: string[] = [];
  let length = 0;
  for (const p of paragraphs(plain(text))) {
    if (
      /^(?:```|\(\w+\)=|:::|#|In the example)/.test(p) ||
      (taken.length > 0 && length + p.length > most)
    )
      break;
    taken.push(p);
    length += p.length;
  }
  // What announces a list or a block that is not taken.
  if (taken.length > 1 && taken.at(-1)?.endsWith(":")) taken.pop();
  return taken.join("\n\n");
}

export function reference(markdown: string): Reference {
  const all: Reference = { instructions: {}, intrinsics: {}, words: {} };
  // What comes after are types, constants and constraints of inline assembly, a letter each.
  let words = true;
  for (const section of markdown.split(/^(?=#{2,4} )/m)) {
    const [heading = ""] = section.split("\n", 1);
    const parts = new Map(
      section.split(/^##### /m).map((part) => {
        const [title = "", ...rest] = part.split("\n");
        return [title.replace(/:$/, ""), rest.join("\n")];
      }),
    );
    const syntax = /```\w*\n([\s\S]*?)```/.exec(parts.get("Syntax") ?? "")?.[1]?.trimEnd() ?? "";
    const overview = start(parts.get("Overview") ?? "", 600);
    const instruction = /^#### '`(\w+)(?: \.\. to)?`' Instruction/.exec(heading)?.[1];
    const names = [...heading.matchAll(/`(llvm(?:\.[a-z][\w]*)+)/g)].map(([, name = ""]) => name);
    if (instruction && overview !== "")
      all.instructions[instruction] = {
        syntax,
        text: [overview, start(parts.get("Semantics") ?? "", 700)].filter(Boolean).join("\n\n"),
      };
    else if (/Intrinsics?$/.test(heading) && overview !== "")
      for (const name of names) {
        const from = syntax.indexOf(`@${name}`);
        const line = syntax.lastIndexOf("\n", from) + 1;
        const declared = from < 0 ? "" : syntax.slice(line, syntax.indexOf(")", from) + 1);
        all.intrinsics[name] = { syntax: declared.trim().replace(/\s+/g, " "), text: overview };
      }
    if (heading === "## Type System") words = false;
    if (!words) continue;
    // "`noalias`" on a line, and ":   " before what is said of it.
    for (const [, terms = "", said = ""] of section.matchAll(
      /^((?:`[^`\n]+`.*\n)+):[ ]+((?:.*\n(?!`|\(\w+\)=|#))*?)(?=\s*\n(?:\S|$))/gm,
    ))
      for (const [, name = ""] of terms.matchAll(/^`"?([a-z][\w-]*)/gm))
        if (name.length > 2) all.words[name] ??= start(said.replace(/^ {3,4}/gm, ""), 500);
  }
  return all;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) throw new Error("usage: reference.ts <LangRef.md> <out.json>");
  writeFileSync(to, `${JSON.stringify(reference(readFileSync(from, "utf8")))}\n`);
}
