/**
 * The compiler's assembly listing (`-S`) as a code item: the functions of the reader's code, in
 * Go's assembly for WebAssembly, each instruction linked to the line it comes from. Left out are
 * the encoded bytes, the relocations, the data symbols and the garbage collector's tables, and the
 * functions the reader did not write: wrappers, and the library's generic ones.
 */
import type { Item } from "@paidia/protocol";
import { MAIN, type Source } from "./messages.ts";

/**
 * `	0x0010 00016 (./main.go:5)	I64Const	$24`: the file, the line, the instruction. After a line
 * directive (./messages.ts, `compiled`) the real place follows: `(main.go:1[./main.go:5])`.
 */
const INSTRUCTION = /^\t0x[0-9a-f]+ \d+ \((?:\.\/)?([^:[]+):(\d+)(?:\[[^\]]*\])?\)\t(.*)$/;
/** The start of a function the compiler made to call another. */
const WRAPPER = /^TEXT\t.*\(SB\), [^,]*\bWRAPPER\b/;
/** The garbage collector's tables and the debugger's marks. */
const TABLES = /^(?:FUNCDATA|PCDATA)\b/;

export function assembly(listing: string, { text, firstLine }: Source): Item[] {
  const document = text.split("\n");
  const lines: string[] = [];
  const mappings: { from: Range; to: Range }[] = [];
  /** The last mapping, while the instructions stay on one line of the code. */
  let last: { row: number; from: Range } | undefined;
  let own = false;
  for (const line of listing.split("\n")) {
    const [, file, number = "", instruction = ""] = INSTRUCTION.exec(line) ?? [];
    if (file === undefined || TABLES.test(instruction)) continue;
    const starts = instruction.startsWith("TEXT\t");
    if (starts) own = file === MAIN && !WRAPPER.test(instruction);
    if (!own) continue;
    if (starts && lines.length > 0) lines.push("");
    lines.push(starts ? instruction : `\t${instruction}`);
    const end = { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
    // An inlined call's instructions are at the library's own lines.
    if (file !== MAIN) {
      last = undefined;
      continue;
    }
    const row = Number(number) - 1 + firstLine;
    if (last?.row === row && !starts) {
      last.from.end = end;
      continue;
    }
    const content = document[row] ?? "";
    const from = { start: { line: end.line, character: 0 }, end };
    last = { row, from };
    mappings.push({
      from,
      to: {
        start: { line: row, character: content.length - content.trimStart().length },
        end: { line: row, character: content.trimEnd().length },
      },
    });
  }
  if (lines.length === 0) return [];
  const data = { language: "text", text: `${lines.join("\n")}\n`, mappings };
  return [{ kind: "application/vnd.playground.code+json", data }];
}

type Position = { line: number; character: number };
type Range = { start: Position; end: Position };
