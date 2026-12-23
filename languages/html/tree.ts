/**
 * The tree that a browser makes of a text in HTML, as an item: each element, text and comment with
 * its place in the text, and beside it what the browser did of its own accord. It adds what the text
 * leaves out (a `<tbody>`), moves what may not stand where it is written (a paragraph in a table),
 * closes what is not closed, and ignores a tag that means nothing where it stands.
 */
import type { Range } from "@paidia/protocol";
import { Text } from "../text.ts";
import { childrenOf, type Element, isElement, isHtml, type Node, type Parsed } from "./parse.ts";

/** What the browser did of its own accord: the `kind` of an item, which its label says too. */
type Deed = "added" | "moved" | "closed" | "ignored";

export interface Item {
  label: string;
  kind?: Deed;
  range?: Range;
  children?: Item[];
}

const VOID = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);
/** Elements whose end tag HTML lets a text leave out: closing one is no repair. */
const MAY_STAY_OPEN = new Set(
  "html head body li dt dd rt rp optgroup option colgroup caption thead tbody tfoot tr td th".split(
    " ",
  ),
);

/** The most nodes and the deepest nesting that are shown. */
const MAX_NODES = 2000;
const MAX_DEPTH = 100;
const MAX_LABEL = 80;

const short = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL - 1)}…` : line;
};

/** A start tag as the browser read it. */
export const startTag = ({ tagName, attrs }: Element): string =>
  short(
    `<${[tagName, ...attrs.map(({ name, value }) => (value ? `${name}="${value}"` : name))].join(" ")}>`,
  );

function labelOf(node: Node): string {
  if (isElement(node)) return startTag(node);
  if ("value" in node) return `“${short(node.value)}”`;
  return "data" in node ? `<!-- ${short(node.data)} -->` : `<!DOCTYPE ${node.name}>`;
}

/** A node on its way to an item. Without a place it comes from no part of the text. */
interface Branch {
  label: string;
  kind?: Deed;
  place?: { from: number; to: number };
  children: Branch[];
}

/** The tags that left no trace in the tree. */
export function ignoredTags({ page, tags }: Parsed): Parsed["tags"] {
  const used = new Set<number>();
  const open: Node[] = [...childrenOf(page)];
  for (let node = open.pop(); node; node = open.pop()) {
    const place = node.sourceCodeLocation;
    if (place) used.add(place.startOffset);
    const end = isElement(node) && node.sourceCodeLocation?.endTag;
    if (end) used.add(end.startOffset);
    open.push(...childrenOf(node));
  }
  return tags.filter(
    ({ name, from, closing }) =>
      !used.has(from) &&
      // A second <html> or <body> gives its attributes to the first.
      !/^(html|body)$/.test(name) &&
      // Alone, these two make an element.
      !(closing && /^(p|br|head)$/.test(name)),
  );
}

export function treeOf(parsed: Parsed, from = 0, to = parsed.text.length): Item[] {
  const { text, page } = parsed;
  const places = new Text(text);
  /** Where each element begins that has been seen: another one from there is the browser's copy. */
  const seen = new Set<number>();
  let nodes = 0;

  /** `next` is where the first of what follows it in its parent begins in the text. */
  function kindOf(node: Node, next: number, parent: Node | undefined): Deed | undefined {
    const place = node.sourceCodeLocation;
    if (!place) return "added";
    if (isElement(node)) {
      if (seen.has(place.startOffset)) return "added";
      seen.add(place.startOffset);
    }
    const around = parent?.sourceCodeLocation;
    const after = around && "endTag" in around ? around.endTag?.startOffset : undefined;
    if ((after !== undefined && place.startOffset >= after) || next < place.startOffset)
      return "moved";
    if (!isElement(node) || ("endTag" in place && place.endTag)) return;
    const { tagName } = node;
    if (
      isHtml(node)
        ? VOID.has(tagName) || MAY_STAY_OPEN.has(tagName)
        : text[place.endOffset - 2] === "/"
    )
      return;
    return "closed";
  }

  function branch(node: Node, next: number, parent: Node | undefined, depth: number): Branch {
    const kind = kindOf(node, next, parent);
    const place = kind === "added" ? undefined : node.sourceCodeLocation;
    return {
      label: labelOf(node),
      ...(kind ? { kind } : {}),
      ...(place ? { place: { from: place.startOffset, to: place.endOffset } } : {}),
      children: branches(childrenOf(node), node, depth + 1),
    };
  }

  function branches(list: readonly Node[], parent: Node | undefined, depth: number): Branch[] {
    const shown = list.filter((n) => !("value" in n && n.nodeName === "#text" && !n.value.trim()));
    // For each node the least place of those after it.
    const next: number[] = [];
    let least = Number.POSITIVE_INFINITY;
    for (let i = shown.length - 1; i >= 0; i--) {
      next[i] = least;
      least = Math.min(least, shown[i]?.sourceCodeLocation?.startOffset ?? least);
    }
    const out: Branch[] = [];
    for (const [i, node] of shown.entries()) {
      if (depth > MAX_DEPTH || nodes >= MAX_NODES) {
        out.push({ label: `… and ${shown.length - i} more`, children: [] });
        break;
      }
      nodes++;
      out.push(branch(node, next[i] ?? least, parent, depth));
    }
    return out;
  }

  const roots = branches(childrenOf(page), undefined, 0);
  for (const tag of ignoredTags(parsed).slice(0, MAX_NODES)) {
    const label = short(text.slice(tag.from, tag.to));
    put(roots, { label, kind: "ignored", place: { from: tag.from, to: tag.to }, children: [] });
  }

  const whole = from <= 0 && to >= text.length;
  /** The item of a branch, if any of it is in the part that is shown. */
  function item({ label, kind, place, children }: Branch, inside: boolean): Item | undefined {
    const here = place ? place.from < to && place.to > from : inside;
    const items = children.flatMap((child) => item(child, here && place !== undefined) ?? []);
    if (!here && !whole && items.length === 0) return;
    return {
      label: kind ? `${label}, ${kind} by the browser` : label,
      ...(kind ? { kind } : {}),
      ...(place && place.from >= from && place.to <= to
        ? { range: places.range(place.from, place.to) }
        : {}),
      ...(items.length > 0 ? { children: items } : {}),
    };
  }
  return roots.flatMap((root) => item(root, false) ?? []);
}

/** The part of the text that a branch and what it holds come from. */
function extent({ place, children }: Branch): { from: number; to: number } | undefined {
  if (place) return place;
  const parts = children.flatMap((child) => extent(child) ?? []);
  if (parts.length === 0) return;
  return { from: Math.min(...parts.map((p) => p.from)), to: Math.max(...parts.map((p) => p.to)) };
}

/** Puts an ignored tag where it stands in the text. */
function put(list: Branch[], tag: Branch): void {
  const at = tag.place?.from ?? 0;
  const around = list.find((branch) => {
    const part = extent(branch);
    return part && part.from <= at && at < part.to && !branch.label.startsWith("“");
  });
  if (around) {
    put(around.children, tag);
    return;
  }
  const before = list.findIndex((branch) => (extent(branch)?.from ?? -1) > at);
  // Past the last of them it still belongs in the body, not after the page.
  const last = list.at(-1);
  if (before < 0 && last && /^<(html|body)\b/.test(last.label)) put(last.children, tag);
  else list.splice(before < 0 ? list.length : before, 0, tag);
}
