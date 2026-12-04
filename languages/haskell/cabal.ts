/**
 * Cuts a package's .cabal file down to its libraries, for the in-browser GHC
 * (modules/languages/_haskell/packages.nix, the framework's docs/plan.md D70, B12). A cabal
 * solver must find every dependency of every stanza it reads, and test
 * suites, benchmarks and executables want packages (`tasty`, `criterion`)
 * that the file repository there does not hold. So the file keeps its
 * libraries only:
 *
 *   - `test-suite`, `benchmark`, `executable` and `foreign-library` stanzas
 *     are removed, whatever the case of the keyword;
 *   - a named library that no remaining stanza mentions is removed, and so on
 *     until nothing changes (one that only a removed stanza used goes too);
 *   - an entry of `build-tool-depends` for a tool the engine does not have
 *     (`alex`, `hspec-discover`: a package from Hackage ships what they
 *     generate) is dropped, and the field with it if none is left.
 *
 * Comments (`--` at the start of a line) are neither stanzas nor mentions.
 * The layout is cabal's own: a block starts at a line in column 0 and holds
 * the lines after it up to the next. Braces instead of layout are refused.
 * An error names the package and the stanza.
 *
 *   node languages/haskell/cabal.ts PACKAGE FILE.cabal TOOLS
 *
 * rewrites the file; TOOLS is a comma-separated list of the tools there are.
 */
import { readFileSync, writeFileSync } from "node:fs";

interface Block {
  /** The lines of the block, the header first (or, before the first header, free lines). */
  lines: string[];
  /** The header's first word, lower case, without a colon: `library`, `test-suite`, `name`. */
  keyword: string;
  /** The word after the keyword: a library's, test suite's or executable's name. */
  name: string | undefined;
  /** Whether the header is a field (`name: x`) and not a stanza. */
  field: boolean;
}

const CUT = new Set(["test-suite", "benchmark", "executable", "foreign-library"]);
const isComment = (line: string) => /^\s*--/.test(line);
const isBlank = (line: string) => /^\s*$/.test(line);
const indentOf = (line: string) => line.length - line.trimStart().length;

/** What a block is called in an error: `test-suite foo`. */
const stanzaLabel = (block: Block) => [block.keyword, block.name].filter(Boolean).join(" ");

function blocks(text: string, pkg: string): Block[] {
  const out: Block[] = [];
  let free: string[] = [];
  const flush = () => {
    if (free.length > 0) out.push({ lines: free, keyword: "", name: undefined, field: false });
    free = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (isBlank(line) || isComment(line) || /^\s/.test(line)) {
      // A body line, or a free one (a comment or blank line after a block stays with it).
      (out.at(-1)?.lines ?? free).push(line);
      continue;
    }
    flush();
    const header = /^([A-Za-z][\w-]*)(:?)\s*(.*)$/.exec(line);
    if (!header) throw new Error(`${pkg}: cannot read the line "${line}"`);
    const [, word = "", colon = "", rest = ""] = header;
    const keyword = word.toLowerCase();
    const name = colon ? undefined : /^([^\s{]+)/.exec(rest)?.[1];
    if (!colon && /\{\s*$/.test(line))
      throw new Error(
        `${pkg}: stanza ${[keyword, name].filter(Boolean).join(" ")} uses braces, not layout`,
      );
    out.push({ lines: [line], keyword, name, field: colon !== "" });
  }
  flush();
  return out;
}

/** The text of a block without comments. */
const code = (block: Block) =>
  block.lines
    .slice(1)
    .filter((line) => !isComment(line))
    .join("\n");

const mentions = (text: string, name: string) =>
  new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`).test(text);

/** `build-tool-depends` of a block without the tools the engine lacks. */
function filterTools(block: Block, pkg: string, tools: ReadonlySet<string>): Block {
  const lines: string[] = [];
  const own = block.lines;
  for (let i = 0; i < own.length; i++) {
    const line = own[i] as string;
    const field = /^(\s*)build-tool-depends\s*:\s*(.*)$/i.exec(line);
    if (!field || isComment(line)) {
      lines.push(line);
      continue;
    }
    const indent = (field[1] as string).length;
    let value = field[2] as string;
    // The continuation: deeper lines, comments and blanks inside the field.
    let end = i + 1;
    while (end < own.length) {
      const next = own[end] as string;
      if (!isBlank(next) && !isComment(next) && indentOf(next) <= indent) break;
      if (!isBlank(next) && !isComment(next)) value += `\n${next}`;
      end++;
    }
    // Blank and comment lines at the field's end belong to what follows.
    while (end > i + 1 && (isBlank(own[end - 1] as string) || isComment(own[end - 1] as string)))
      end--;
    const entries = value
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
    for (const entry of entries) {
      if (!/^[\w-]+(:[\w-]+)?(\s|$)/.test(entry))
        throw new Error(
          `${pkg}: stanza ${stanzaLabel(block)}: cannot read the tool "${entry}" in build-tool-depends`,
        );
    }
    const kept = entries.filter((entry) => {
      const [, pkgName = "", exe] = /^([\w-]+)(?::([\w-]+))?/.exec(entry) ?? [];
      return tools.has(exe ?? pkgName);
    });
    if (kept.length > 0) lines.push(`${" ".repeat(indent)}build-tool-depends: ${kept.join(", ")}`);
    i = end - 1;
  }
  return { ...block, lines };
}

export function cutStanzas(text: string, pkg: string, tools: ReadonlySet<string>): string {
  let kept = blocks(text, pkg).filter((block) => !CUT.has(block.keyword));
  // To a fixed point: a library nobody mentions goes, and what only it mentioned.
  for (let changed = true; changed; ) {
    changed = false;
    kept = kept.filter((block) => {
      if (block.keyword !== "library" || block.name === undefined) return true;
      const others = kept.filter((other) => other !== block).map(code);
      const used = others.some((other) => mentions(other, block.name as string));
      if (!used) changed = true;
      return used;
    });
  }
  if (!kept.some((block) => block.keyword === "library"))
    throw new Error(`${pkg}: no library is left after cutting the other stanzas`);
  const result = kept.map((block) => filterTools(block, pkg, tools));
  return `${result.flatMap((block) => block.lines).join("\n")}\n`.replace(/\n{3,}/g, "\n\n");
}

if (import.meta.main) {
  const [pkg, file, tools] = process.argv.slice(2);
  if (!pkg || !file || tools === undefined) throw new Error("usage: cabal.ts PACKAGE FILE TOOLS");
  const text = readFileSync(file, "utf8");
  writeFileSync(
    file,
    cutStanzas(text, pkg, new Set(tools.split(",").filter((tool) => tool !== ""))),
  );
}
