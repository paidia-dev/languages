/**
 * The compiler's listings, made ready for the page. Both say which line of the program a part
 * comes from, Core Erlang in a comment, BEAM assembly in an instruction: that becomes a link
 * between the lines (`from`), and the comment goes. Core Erlang's strings, printed as lists of
 * numbers, become string literals, which the language has too.
 */
export interface Listing {
  text: string;
  /** Line `line` of the listing (from 0) comes from line `source` of the program (from 1). */
  from: { line: number; source: number }[];
}

const TAB = 8;

/** Tabs, which the compiler counts eight wide, as spaces. */
function untabbed(line: string): string {
  let out = "";
  for (const c of line) out += c === "\t" ? " ".repeat(TAB - (out.length % TAB)) : c;
  return out;
}

/** `[72|[105]]` as `"Hi"`, where every element is a character that prints: the same term. */
export function strings(core: string): string {
  return core.replace(/(?:\[\d+\|)*\[\d+\]+/g, (list) => {
    const codes = (list.match(/\d+/g) ?? []).map(Number);
    const closed = /\]+$/.exec(list)?.[0].length ?? 0;
    const prints = (c: number) => (c >= 32 && c < 127) || c === 9 || c === 10 || c >= 160;
    if (closed < codes.length || codes.length < 2 || !codes.every(prints)) return list;
    // What closes more than the list is the text around it.
    return `${JSON.stringify(String.fromCodePoint(...codes))}${"]".repeat(closed - codes.length)}`;
  });
}

export function coreListing(core: string): Listing {
  const out: string[] = [];
  const from: Listing["from"] = [];
  let source: number | undefined;
  for (const raw of strings(core.trimEnd()).split("\n")) {
    const line = untabbed(raw);
    const mark = /^(.*?)%% Line (\d+)\s*$/.exec(line);
    if (mark) {
      source = Number(mark[2]);
      // The comment ends a line that began before it: what follows goes there.
      if (mark[1]?.trim() !== "") out.push(mark[1] as string);
      continue;
    }
    if (source !== undefined) from.push({ line: out.length, source });
    source = undefined;
    out.push(line);
  }
  return { text: `${out.join("\n")}\n`, from };
}

export function assemblyListing(assembly: string): Listing {
  const out: string[] = [];
  const from: Listing["from"] = [];
  let source: number | undefined;
  for (const raw of assembly
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()
    .split("\n")) {
    const line = untabbed(raw);
    const mark = /^\s*\{line,\[(?:\{location,"(?!hidden\.erl")[^"]*",(\d+)\})?.*\]\}\.$/.exec(line);
    if (mark) {
      source = mark[1] === undefined ? undefined : Number(mark[1]);
      continue;
    }
    // A label begins another function or branch, whose place is given after it.
    if (/^\S|^ {2}\{label/.test(line)) source = undefined;
    else if (source !== undefined) from.push({ line: out.length, source });
    out.push(line);
  }
  return { text: `${out.join("\n")}\n`, from };
}
