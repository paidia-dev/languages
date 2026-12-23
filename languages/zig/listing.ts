/**
 * What Zig makes of a program on the way, for reading: its two intermediate forms, and the reader's
 * functions in WebAssembly's text format, each line linked to the one it comes from.
 */
import type { Item, Range } from "@paidia/protocol";
import { type Places, shownName } from "./places.ts";
import { MAIN, type Source } from "./source.ts";

const code = (text: string, mappings?: { from: Range; to: Range }[]): Item => ({
  kind: "application/vnd.playground.code+json",
  data: { language: "text", text, ...(mappings ? { mappings } : {}) },
});

/** `ast-check -t`: the text as Zig reads it, before it knows a type; without the sizes at its head. */
export const zir = (output: string): Item => code(output.replace(/^(?:#.*\n)+/, ""));

const FUNCTION = /^# Begin Function AIR: (main\..*):\n((?:.*\n)*?)# End Function AIR: .*$/gm;

/** `--verbose-air`: the reader's functions with their types, one for each set of those a call has. */
export function air(output: string): Item[] {
  const functions = [...output.matchAll(FUNCTION)].map(
    ([, name = "", body = ""]) => `${shownName(name)}:\n${body.replace(/^#.*\n/gm, "")}`,
  );
  return functions.length > 0 ? [code(functions.join("\n"))] : [];
}

/** The name of a function in WebAssembly's text: `(func $main.sum (;12;) (type 3)`, `(func $"#func12 a b"`. */
const HEAD = /^ {2}\(func \$(?:"([^"]*)"|(\S+))/;

/**
 * The reader's functions of a program. `printed` has a line for each of the program's text, after the
 * offset of what it says and a tab (./printer).
 */
export function wasm(printed: string, places: Places, source: Source): Item[] {
  const lines: string[] = [];
  const mappings: { from: Range; to: Range }[] = [];
  let own = false;
  /** The line of the code that the last mapping leads to. */
  let last: number | undefined;
  for (const row of printed.split("\n")) {
    const tab = row.indexOf("\t");
    const text = row.slice(tab + 1);
    const head = HEAD.exec(text);
    if (head) {
      own = /^main\./.test(head[1] ?? head[2] ?? "");
      last = undefined;
      if (own && lines.length > 0) lines.push("");
    } else if (/^ {2}\S/.test(text) && text !== "  )") own = false;
    if (!own) continue;
    lines.push(text.slice(2));
    const at = tab > 0 && !head ? places.offset(Number(row.slice(0, tab)))?.at : undefined;
    const line = at?.file === MAIN ? source.position(at.line, at.column)?.line : undefined;
    const end = { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
    const before = mappings.at(-1);
    if (line !== undefined && line === last && before) before.from.end = end;
    else if (line !== undefined) {
      const code = source.line(line);
      mappings.push({
        from: { start: { line: end.line, character: 0 }, end },
        to: {
          start: { line, character: code.length - code.trimStart().length },
          end: { line, character: code.trimEnd().length },
        },
      });
    }
    last = line;
  }
  return lines.length > 0 ? [code(`${lines.join("\n")}\n`, mappings)] : [];
}
