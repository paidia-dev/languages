/**
 * The files a script leaves in its directory, as one tree: each directory with what is in it,
 * each file with its size and, if it is text, its first lines.
 */
import type { KindData } from "@paidia/protocol";

type Tree = KindData<"application/vnd.playground.tree+json">;

/** One entry the engine lists (engine/src/lib.rs): a directory has neither size nor text. */
export interface Entry {
  /** Relative to the script's directory. */
  path: string;
  size?: number;
  /** The start of a text file. */
  text?: string;
  /** Where a symbolic link points. */
  target?: string;
  /** Not an entry: there are more than the engine lists. */
  more?: true;
}

/** Lines of each file shown. */
const LINES = 12;

/** A line as the tree shows it: its indentation, and an empty line's height, kept. */
const shown = (line: string) =>
  line === ""
    ? "\u00a0"
    : line.replace(/^[ \t]+/, (s) => s.replace(/\t/g, "    ").replace(/ /g, "\u00a0"));

function contents(entry: Entry): Tree[] {
  if (!entry.text) return [];
  const lines = entry.text.replace(/\n$/, "").split("\n");
  const cut = lines.length > LINES || entry.text.length < (entry.size ?? 0) / 4;
  return [
    ...lines.slice(0, LINES).map((line) => ({ label: shown(line), kind: "line" })),
    ...(cut ? [{ label: "…", kind: "more" }] : []),
  ];
}

function label(name: string, entry: Entry): string {
  if (entry.target !== undefined) return `${name} → ${entry.target}`;
  if (entry.size === undefined) return `${name}/`;
  return `${name} (${entry.size} ${entry.size === 1 ? "byte" : "bytes"})`;
}

/** The tree of `entries`, which are sorted by path; `undefined` when there is none. */
export function fileTree(root: string, entries: Entry[]): Tree | undefined {
  if (entries.length === 0) return undefined;
  const top: Tree & { children: Tree[] } = { label: root, kind: "directory", children: [] };
  const directories = new Map([["", top.children]]);
  for (const entry of entries) {
    if (entry.more) {
      top.children.push({ label: "…", kind: "more" });
      break;
    }
    const slash = entry.path.lastIndexOf("/");
    const siblings = directories.get(entry.path.slice(0, Math.max(slash, 0))) ?? top.children;
    const directory = entry.size === undefined && entry.target === undefined;
    const children = contents(entry);
    if (directory) directories.set(entry.path, children);
    siblings.push({
      label: label(entry.path.slice(slash + 1), entry),
      kind: directory ? "directory" : "file",
      children,
    });
  }
  return top;
}
