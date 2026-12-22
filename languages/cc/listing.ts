/**
 * clang's intermediate results, made for reading: LLVM's IR, WebAssembly's assembly and the
 * preprocessed source, each without what only a tool needs, and with the functions of the
 * library left out. Line tables (`-gline-tables-only`) say which line a part comes from.
 */
import type { Item, Range } from "@paidia/protocol";
import { CONTEXT, type Source as WholeSource } from "./source.ts";

/** What a listing asks of the text it is made from. */
type Source = Pick<WholeSource, "holds" | "line" | "position">;

interface Mapping {
  from: Range;
  to: Range;
}

/** The lines of a listing, each with the document's line it comes from. */
class Listing {
  readonly #source: Source;
  readonly #lines: string[] = [];
  readonly #mappings: Mapping[] = [];

  constructor(source: Source) {
    this.#source = source;
  }

  /** Adds a line, and the place it comes from: a line (from 1) of the file `name`. */
  add(text: string, place?: Place) {
    // One blank line at most, and none first.
    if (text === "") {
      if ((this.#lines.at(-1) ?? "") !== "") this.#lines.push(text);
      return;
    }
    const to = place && place.line > 0 && this.#source.position(place.name, place.line, 1);
    const last = this.#mappings.at(-1);
    const at = this.#lines.length;
    this.#lines.push(text);
    if (!to) return;
    const end = { line: at, character: text.length };
    if (last && last.to.start.line === to.line && last.from.end.line === at - 1)
      last.from.end = end;
    else
      this.#mappings.push({
        from: { start: { line: at, character: 0 }, end },
        to: { start: to, end: { ...to, character: this.#source.line(to.line).length } },
      });
  }

  item(language: string): Item {
    const text = `${this.#lines.join("\n").trimEnd()}\n`;
    return {
      kind: "application/vnd.playground.code+json",
      data: { language, text, mappings: this.#mappings },
    };
  }
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

interface Line {
  text: string;
  place?: Place | undefined;
}
interface Place {
  name: string;
  line: number;
  /** In bytes, from 1; only LLVM's IR has it. */
  column?: number;
}
/** A part of a listing with a name: a function, a global, a type, a declaration. */
interface Part {
  lines: Line[];
  names: string[];
  /** Shown only where a part that is shown names it: a declaration, a string, a type. */
  onUse: boolean;
}

/** The parts to show: the reader's own, and what they name. */
function used(parts: Part[], word: RegExp): Part[] {
  const byName = new Map<string, Part[]>();
  for (const part of parts)
    for (const name of part.names) byName.set(name, [...(byName.get(name) ?? []), part]);
  const shown = new Set(parts.filter((part) => !part.onUse));
  // The set grows while it is walked, and the walk meets what it gained.
  for (const part of shown)
    for (const { text } of part.lines)
      for (const [name] of text.matchAll(word))
        for (const found of byName.get(name) ?? []) shown.add(found);
  return parts.filter((part) => shown.has(part));
}

/** The parts in the order they came, apart where one has lines of its own. */
function write(listing: Listing, parts: Part[]) {
  let last: Part | undefined;
  for (const part of parts) {
    if (last && (part.lines.length > 1 || last.lines.length > 1)) listing.add("");
    for (const { text, place } of part.lines) listing.add(text, place);
    last = part;
  }
}

/** Which place in the files that `holds` names a line of LLVM's IR comes from, of the text `lines`. */
function placesOfIr(lines: string[], holds: (name: string) => boolean) {
  // The debug information: a location is a line and a scope, a scope leads to a file.
  const nodes = new Map<string, string>();
  for (const line of lines) {
    const node = /^(!\d+) = (?:distinct )?(!DI\w+\(.*\))$/.exec(line);
    if (node) nodes.set(node[1] as string, node[2] as string);
  }
  const field = (node: string, name: string) =>
    new RegExp(`\\b${name}: ("[^"]*"|!\\d+|\\d+)`).exec(node)?.[1];
  const fileOf = (scope: string | undefined): string => {
    const node = scope === undefined ? undefined : nodes.get(scope);
    if (node === undefined) return "";
    if (node.startsWith("!DIFile")) return field(node, "filename")?.slice(1, -1) ?? "";
    return fileOf(field(node, "file") ?? field(node, "scope"));
  };
  /** For the code of an inlined function, where it was called. */
  const placeOf = (line: string | undefined): Place | undefined => {
    let id = / !dbg (!\d+)/.exec(line ?? "")?.[1];
    while (id !== undefined) {
      const node: string = nodes.get(id) ?? "";
      const [line, column] = ["line", "column"].map((name) => Number(field(node, name) ?? 0));
      const place = { name: fileOf(id), line: line as number, column: column as number };
      if (holds(place.name)) return place;
      id = field(node, "inlinedAt");
    }
    return undefined;
  };
  // An `invoke` says its place on its second line.
  return (at: number): Place | undefined => {
    const line = lines[at] ?? "";
    return placeOf(line) ?? (/\binvoke /.test(line) ? placeOf(lines[at + 1]) : undefined);
  };
}

/**
 * Where the reader's code, or what comes before it, first uses the function or variable `symbol`, in
 * clang's IR of both.
 */
export function useInIr(output: string, source: Source, symbol: string): Place | undefined {
  const lines = output.split("\n");
  const placeOf = placesOfIr(lines, (name) => source.holds(name) || name === CONTEXT);
  for (const [i, line] of lines.entries())
    if (/^ /.test(line) && [...line.matchAll(IR_NAMES)].some(([, a, b]) => (a ?? b) === symbol)) {
      const place = placeOf(i);
      if (place && place.line > 0) return place;
    }
  return undefined;
}
const IR_NAMES = /@(?:"([^"]*)"|([\w.$-]+))/g;

/** `-S -emit-llvm -gline-tables-only`. */
export function llvmIr(output: string, source: Source): Item {
  const lines = output.split("\n");
  const placeOf = placesOfIr(lines, (name) => source.holds(name));
  const parts: Part[] = [];
  let library = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const text = tidyIr(line);
    if (line.startsWith("define ")) {
      const end = lines.indexOf("}", i);
      const from = i;
      i = end;
      if (!placeOf(from)) {
        library++;
        continue;
      }
      parts.push({
        lines: lines
          .slice(from, end + 1)
          .map((line, j) => ({ text: tidyIr(line), place: placeOf(from + j) })),
        names: IR_NAME.exec(text) ?? [],
        onUse: false,
      });
    } else if (/^[%@]|^declare /.test(line))
      parts.push({
        lines: [{ text }],
        names: IR_NAME.exec(text) ?? [],
        onUse:
          !line.startsWith("@") ||
          /^@\S+ = (?:private|external|linkonce_odr|hidden alias)\b/.test(line),
      });
  }
  const listing = new Listing(source);
  // Without it a tool takes the text for one of its own machine's.
  listing.add(lines.find((line) => line.startsWith("target triple = ")) ?? "");
  listing.add("");
  write(listing, used(parts, new RegExp(IR_NAME, "g")));
  if (library > 0) {
    listing.add("");
    listing.add(`; ${count(library, "function")} of the library not shown`);
  }
  return listing.item("text");
}
const IR_NAME = /[%@](?:"[^"]*"|[\w.$-]+)/;

/** A line of LLVM's IR without its metadata and the numbers of attribute groups. */
const tidyIr = (line: string) =>
  line
    .replace(
      /,? !(?:dbg|tbaa(?:\.struct)?|prof|srcloc|noundef|range|nonnull|align|heapallocsite) !\d+/g,
      "",
    )
    .replace(/,? !llvm\.\w+(?:\.\w+)* !\d+/g, "")
    .replace(/(?<=[)\w"]) #\d+(?=$| |,)/g, "")
    .trimEnd();

/** `-S -gline-tables-only`: LLVM's assembly for WebAssembly. */
export function wasmText(output: string, source: Source): Item {
  const parts: Part[] = [];
  let library = 0;
  /** The section's kind: no text of debug information, and a library's data only where used. */
  let section: "own" | "shared" | "none" = "own";
  let at: Place | undefined;
  /** The function or data that is being read. */
  let part: Part | undefined;
  /** Its first place, which is the function's own: a library's function is not shown. */
  let first: string | undefined;
  for (const line of output.split("\n")) {
    const heading = /^\s*\.section\s+([^\s,]+)(.*)/.exec(line);
    if (heading) {
      const [, name = "", rest = ""] = heading;
      section = /^"?\.(?:debug_|custom_section)/.test(name)
        ? "none"
        : rest.includes(",comdat")
          ? "shared"
          : "own";
      continue;
    }
    if (section === "none") continue;
    const loc = /^\s*\.loc\s.*# (.*)$/.exec(line)?.[1];
    if (loc !== undefined) {
      first ??= loc;
      // "vector.h:466:90 @[ main.cpp:8:5 ]": the place in the reader's code, if any. No line: as before.
      const place = [...loc.matchAll(/(?:^|@\[ )([^\s:]+):(\d+):\d+/g)].find(([, name = ""]) =>
        source.holds(name),
      );
      const lineOf = Number(place?.[2] ?? 0);
      if (lineOf > 0) at = { name: place?.[1] as string, line: lineOf };
      else if (!loc.includes(":0:")) at = undefined;
      continue;
    }
    const declared = /^\s*\.(\w+)\s+([\w.$]+)/.exec(line);
    // The comments stand far to the right.
    const text = line
      .replace(/^\t(\S+)[\t ]+/, (_, name: string) => `    ${name.padEnd(11)} `)
      .replaceAll("\t", "    ")
      .replace(/ {2,}#(?= )/, "  #")
      .trimEnd();
    const label = /^([\w.$]+):/.exec(line)?.[1];
    const isFunction = /^\s*\.type\s+\S+,@function/.test(line);
    if (label !== undefined && !label.startsWith(".LBB")) {
      if (/^\.L(?:tmp|func_|line)/.test(label)) continue;
      const onUse = section === "shared" || label.startsWith(".L");
      if (!part || part.lines.length > 0) {
        part = { lines: [], names: [], onUse };
        parts.push(part);
      }
      part.lines.push({ text: text.replace(/\s+# @.*$/, "") });
      part.names.push(label);
    } else if (isFunction) {
      part = { lines: [], names: [], onUse: false };
      parts.push(part);
      first = undefined;
      at = undefined;
    } else if (
      /^(?:file|text|globl|weak|hidden|size|p2align|ident|no_dead_strip|type|set)$/.test(
        declared?.[1] ?? "",
      ) ||
      /^(?:\S+ = \S+|# %bb\.\d+:.*)?$/.test(text)
    ) {
      // What only a linker reads, another name for a function, a block no branch leads to.
    } else if (part) {
      part.lines.push({ text, place: at });
      if (/^\s*end_function/.test(line)) {
        if (!source.holds(first?.split(":")[0] ?? "")) {
          parts.splice(parts.indexOf(part), 1);
          // The entry clang adds has no place at all.
          if (first !== undefined) library++;
        }
        part = undefined;
      }
    } else if (declared)
      parts.push({ lines: [{ text }], names: [declared[2] as string], onUse: true });
  }
  const listing = new Listing(source);
  // Every function's type stands before the first of them; one shown below has its own there.
  const defined = new Set(parts.filter((p) => p.lines.length > 1).flatMap((p) => p.names));
  const shown = used(parts, /[\w.$]+/g);
  write(
    listing,
    shown.filter((p) => p.lines.length > 1 || !defined.has(p.names[0] as string)),
  );
  if (library > 0) {
    listing.add("");
    listing.add(`# ${count(library, "function")} of the library not shown`);
  }
  return listing.item("text");
}

/** `-E`: the reader's lines with their macros expanded, each header a comment. */
export function preprocessed(output: string, source: Source, language: string): Item {
  const listing = new Listing(source);
  let name = "";
  let line = 0;
  let header: { path: string; lines: number } | undefined;
  for (const text of output.split("\n")) {
    const marker = /^# (\d+) "([^"]*)"(?: \d)*$/.exec(text);
    if (marker) {
      name = marker[2] as string;
      line = Number(marker[1]);
      if (header && source.holds(name)) {
        if (header.lines > 0) listing.add(`// <${header.path}>: ${count(header.lines, "line")}`);
        header = undefined;
      } else if (!source.holds(name) && !name.startsWith("<"))
        header ??= { path: name.replace(/^.*\/(?:v1|wasm32-wasip1|include)\//, ""), lines: 0 };
      continue;
    }
    if (header) {
      if (text.trim() !== "") header.lines++;
    } else if (source.holds(name)) listing.add(text.trimEnd(), { name, line });
    line++;
  }
  return listing.item(language);
}
