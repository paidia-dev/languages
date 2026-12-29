/**
 * How the reader's structs, classes and unions lie in memory: a picture for each, its bytes in rows from the
 * left, with the bytes that hold nothing. clang says it all in its debug information (`-g`, and
 * `-fno-eliminate-unused-debug-types` for a type that nothing uses).
 */
import type { Item, PictureArea, Range } from "@paidia/protocol";
import { areasOf } from "../areas.ts";
import { cut, escaped, MUTED, place, ROW, svg, TRACK, wide } from "../chart.ts";
import { described } from "../described.ts";
import { count, note } from "../show.ts";
import { field, fileOf, nodesOf } from "./debug.ts";
import type { Source as WholeSource } from "./source.ts";

type Source = Pick<WholeSource, "line" | "position">;

/** A member, or what lies between two; places and sizes in bits. */
interface Part {
  name: string;
  type: string;
  at: number;
  size: number;
  isPadding?: true;
  /** The file and the line that declare it. */
  file?: string;
  line?: number;
}
interface Struct {
  kind: "struct" | "class" | "union";
  name: string;
  /** The line that declares it. */
  line: number;
  size: number;
  /** The size of the largest number or pointer in it. */
  widest: number;
  parts: Part[];
}

/** As many pictures of one program. */
const MAX_STRUCTS = 40;
/** The parts of a picture, in pixels. */
const [ACROSS, HIGH, GAP, SMALL] = [320, 38, 6, 11];

const KINDS: Record<string, Struct["kind"]> = {
  DW_TAG_structure_type: "struct",
  DW_TAG_class_type: "class",
  DW_TAG_union_type: "union",
};

/** The structs, classes and unions whose file `isOwn`, in the order of the program. */
export function structsOf(ir: string, isOwn: (file: string) => boolean): Struct[] {
  const nodes = nodesOf(ir.split("\n"));
  const nodeOf = (id: string | undefined) => nodes.get(id ?? "") ?? "";
  const tagOf = (node: string) => /^!DI\w+\(tag: (\w+)/.exec(node)?.[1] ?? "";
  const kindOf = (node: string) => KINDS[tagOf(node)];
  const textOf = (node: string, name: string) => field(node, name)?.slice(1, -1) ?? "";
  const numberOf = (node: string, name: string) => Number(field(node, name) ?? 0);
  const elementsOf = (node: string) =>
    (nodeOf(field(node, "elements")).match(/!\d+/g) ?? []).map(nodeOf);

  /** A type without a name is called by the `typedef` of it, or by the member that has it. */
  const users = new Map<string, string>();
  for (const node of nodes.values()) {
    const [type, tag] = [field(node, "baseType"), tagOf(node)];
    if (type && textOf(node, "name") && (tag === "DW_TAG_typedef" || tag === "DW_TAG_member"))
      if (!users.has(type) || tag === "DW_TAG_typedef") users.set(type, node);
  }
  const nameOf = (id: string | undefined): string => {
    const type = nodeOf(id);
    const node = textOf(type, "name") ? type : (users.get(id ?? "") ?? type);
    const own = textOf(node, "name");
    const scope = field(node, "scope");
    const outer = kindOf(nodeOf(scope)) ? nameOf(scope) : "";
    if (own) return outer ? `${outer}::${own}` : own;
    return outer ? `in ${outer}` : "without a name";
  };
  const typeOf = (id: string | undefined): string => {
    const node = nodeOf(id);
    const base = () => typeOf(field(node, "baseType"));
    const pointer = (sign: string) => {
      const to = base();
      if (to === "") return "function pointer";
      return /[*&]$/.test(to) ? to + sign : `${to} ${sign}`;
    };
    if (node === "") return "void";
    if (node.startsWith("!DIBasicType")) return textOf(node, "name");
    switch (tagOf(node)) {
      case "DW_TAG_pointer_type":
        return pointer("*");
      case "DW_TAG_reference_type":
        return pointer("&");
      case "DW_TAG_rvalue_reference_type":
        return pointer("&&");
      case "DW_TAG_const_type":
        return base().endsWith("*") ? `${base()}const` : `const ${base()}`;
      case "DW_TAG_volatile_type":
        return `volatile ${base()}`;
      case "DW_TAG_restrict_type":
        return base();
      case "DW_TAG_atomic_type":
        return `_Atomic ${base()}`;
      case "DW_TAG_array_type": {
        const counts = elementsOf(node).map((one) => field(one, "count") ?? "");
        return `${base()}${counts.map((n) => `[${n}]`).join("")}`;
      }
      case "":
        return "";
    }
    return textOf(node, "name") || (kindOf(node) ?? "enum");
  };
  /** The size of the largest number or pointer in a type. */
  const widestIn = (id: string | undefined): number => {
    const node = nodeOf(id);
    if (kindOf(node))
      return Math.max(8, ...elementsOf(node).map((part) => widestIn(field(part, "baseType"))));
    if (/^DW_TAG_(?:pointer|reference|rvalue_reference|enumeration)_type$/.test(tagOf(node)))
      return numberOf(node, "size");
    const base = field(node, "baseType");
    return base ? widestIn(base) : numberOf(node, "size");
  };

  /** The members, those of the classes that it builds on too, and which of these have no fixed place. */
  const partsOf = (node: string, start = 0): { parts: Part[]; virtual: string[] } => {
    const [parts, virtual]: [Part[], string[]] = [[], []];
    for (const one of elementsOf(node)) {
      const [at, type] = [start + numberOf(one, "offset"), field(one, "baseType")];
      if (tagOf(one) === "DW_TAG_inheritance") {
        if (one.includes("DIFlagVirtual")) virtual.push(nameOf(type));
        else {
          const base = partsOf(nodeOf(type), at);
          parts.push(...base.parts);
          virtual.push(...base.virtual);
        }
        continue;
      }
      const size = numberOf(one, "size");
      if (tagOf(one) !== "DW_TAG_member" || one.includes("DIFlagStaticMember") || size === 0)
        continue;
      const name = textOf(one, "name");
      const inner = nodeOf(type);
      // `union { int i; float f; };`: its members are used as if they were this one's.
      const names = () => elementsOf(inner).map((part) => textOf(part, "name"));
      const [between, kind] = kindOf(inner) === "union" ? [" | ", "union"] : [", ", "struct"];
      parts.push({
        ...(name.startsWith("_vptr")
          ? { name: "vtable", type: "pointer" }
          : { name: name || names().join(between), type: name ? typeOf(type) : kind }),
        at,
        size,
        file: fileOf(nodes, field(one, "file")),
        line: numberOf(one, "line"),
      });
    }
    return { parts: parts.sort((a, b) => a.at - b.at), virtual };
  };

  const found: (Struct & { file: string })[] = [];
  for (const [id, node] of nodes) {
    const kind = kindOf(node);
    const file = kind ? fileOf(nodes, field(node, "file")) : "";
    if (!kind || !isOwn(file) || node.includes("DIFlagFwdDecl")) continue;
    const { parts, virtual } = partsOf(node);
    const size = numberOf(node, "size");
    const name = nameOf(id);
    // What clang makes itself, and a lambda without anything in it.
    if (name.startsWith("__") || (parts.length === 0 && !textOf(node, "name"))) continue;
    found.push({
      ...{ kind, name, size, file, line: numberOf(node, "line"), widest: widestIn(id) },
      parts: kind === "union" ? parts : filled(parts, size, virtual),
    });
  }
  return found.sort((a, b) => Number(a.file < b.file) - Number(a.file > b.file) || a.line - b.line);
}

/** With what lies between the members, and after them. */
function filled(parts: Part[], size: number, virtual: string[]): Part[] {
  const all: Part[] = [];
  let end = 0;
  const upTo = (at: number, rest: Omit<Part, "at" | "size">) => {
    if (at > end) all.push({ ...rest, at: end, size: at - end });
  };
  const padding = { name: "padding", type: "", isPadding: true } as const;
  // `[[no_unique_address]]` lets a member that holds nothing stand where the next one does.
  for (const part of parts.filter(({ at }, i) => at !== parts[i + 1]?.at)) {
    upTo(part.at, padding);
    all.push(part);
    end = Math.max(end, part.at + part.size);
  }
  // A virtual base stands after the rest. Where, each object says itself.
  upTo(
    size,
    virtual.length > 0 ? { name: virtual.join(", "), type: "virtual base, and padding" } : padding,
  );
  return all;
}

/** `3 bytes`, `3 bits`, `2 bytes and 3 bits`. */
const long = (all: number) => {
  const [bytes, bits] = [Math.floor(all / 8), all % 8];
  return [
    ...(bytes > 0 || bits === 0 ? [count(bytes, "byte")] : []),
    ...(bits > 0 ? [count(bits, "bit")] : []),
  ].join(" and ");
};

/** What a part is, in words. */
const said = ({ name, type, size, isPadding }: Part) =>
  isPadding ? `${long(size)} of padding` : [name, type, long(size)].filter(Boolean).join(", ");

const TYPE = `fill='${MUTED}' font-size='${SMALL}'`;
/** Letters of the small size are as wide as this part of the others. */
const SMALLER = SMALL / 13;

function draw(struct: Struct, source: Source): Item {
  const { kind, name, size, widest, parts } = struct;
  const isUnion = kind === "union";
  const padding = parts.reduce((sum, part) => sum + (part.isPadding ? part.size : 0), 0);
  const heading = `${kind} ${name}`;
  const about = [
    long(size),
    ...(isUnion ? ["shared by its members"] : padding > 0 ? [`${long(padding)} of padding`] : []),
  ].join(", ");
  // A row holds as many bits as the largest number in it: what lies across two rows, no processor likes.
  const row = widest > 32 ? 64 : 32;
  const left = wide([String(Math.floor(size / 8))]) + 8;
  const x = (bit: number) => left + (bit / row) * ACROSS;
  const drawn: string[] = [];
  const areas: PictureArea[] = [];
  let y = ROW;
  /** How low each row of a struct stands, by its number; a union has rows of its own for each member. */
  let rows = new Map<number, number>();
  const rowAt = (n: number, height = HIGH) => {
    const known = rows.get(n);
    if (known !== undefined) return known;
    const top = y;
    y += height + GAP;
    rows.set(n, top);
    drawn.push(
      `<text x='${left - 8}' y='${top + 16}' text-anchor='end' ${TYPE}>${(n * row) / 8}</text>`,
    );
    return top;
  };
  for (const part of parts) {
    if (isUnion) rows = new Map();
    const end = part.at + part.size;
    const [first, last] = [Math.floor(part.at / row), Math.ceil(end / row) - 1];
    // Of an array of many rows the first and the last are drawn.
    const hidden = last - first > 3 ? last - first - 1 : 0;
    const tops: number[] = [];
    for (const n of hidden ? [first, last] : range(first, last)) {
      if (n === last && hidden) {
        const words = `${count(hidden, "row")} more`;
        drawn.push(
          `<text x='${place(x(row / 2))}' y='${y + 9}' text-anchor='middle' ${TYPE}>${words}</text>`,
        );
        y += ROW - 4;
      }
      const top = rowAt(n);
      tops.push(top);
      const [from, to] = [x(Math.max(part.at - n * row, 0)), x(Math.min(end - n * row, row))];
      drawn.push(box(from, to, top, { opens: n > first, goesOn: n < last }, part.isPadding));
      if (n === first) drawn.push(...words(part, from, to, top));
    }
    const [from, to] =
      first === last ? [x(part.at % row), x((part.at % row) + part.size)] : [left, x(row)];
    const [top = 0, bottom = top] = [tops[0], tops.at(-1)];
    areas.push({
      box: [place(from), top, place(to - from), bottom - top + HIGH],
      ranges: placeOf(part, struct, source),
      label: `${said(part)}, from byte ${Math.floor(part.at / 8)}`,
    });
  }
  const title = `${heading}: ${about}`;
  const across = Math.max(left + ACROSS + 1, wide([heading]) + wide([about]) * SMALLER + 12);
  const head = [
    `<defs><pattern id='p' width='6' height='6' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'><path stroke='${MUTED}' stroke-opacity='.45' d='M0 0V6'/></pattern></defs>`,
    `<text x='0' y='14' font-weight='bold'>${escaped(heading)}</text>`,
    `<text x='${place(wide([heading]) + 10)}' y='14' ${TYPE}>${escaped(about)}</text>`,
  ];
  return {
    kind: "image/svg+xml",
    data: svg(across, y - GAP + 1, title, [...head, ...drawn]),
    text: described(
      title,
      parts.map((part) => `${Math.floor(part.at / 8)}: ${said(part)}`),
    ),
    areas: areasOf(areas),
  };
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** A part's box in one row. It has no side where the part goes on in the row before or after. */
function box(
  from: number,
  to: number,
  top: number,
  { opens, goesOn }: { opens: boolean; goesOn: boolean },
  isPadding = false,
): string {
  const [a, b, c, d] = [from + 0.5, to + 0.5, top + 0.5, top + HIGH - 0.5].map(place);
  const fill = `<path fill='${isPadding ? "url(#p)" : TRACK}' d='M${a} ${c}H${b}V${d}H${a}z'/>`;
  const sides = `M${a} ${c}H${b}M${a} ${d}H${b}${opens ? "" : `M${a} ${c}V${d}`}${goesOn ? "" : `M${b} ${c}V${d}`}`;
  const dashed = isPadding ? " stroke-dasharray='3 3'" : "";
  return `${fill}<path fill='none' stroke='${MUTED}'${dashed} d='${sides}'/>`;
}

/** The name and the type in a box, as much of them as has room. */
function words({ name, type, isPadding }: Part, from: number, to: number, top: number): string[] {
  const fitting = (text: string, scale: number) => {
    const most = Math.floor((to - from - 6) / (wide(["m"]) * scale));
    return text.length <= most ? text : most > 2 ? cut(text, most) : "";
  };
  const at = place(from + 5);
  if (isPadding) {
    const text = [name, "pad"].find((word) => fitting(word, SMALLER) === word) ?? "";
    // The hatching stays off the letters.
    const width = place(wide([text]) * SMALLER + 4);
    return text === ""
      ? []
      : [
          `<rect x='${place(from + 3)}' y='${top + 11}' width='${width}' height='16' fill='var(--pg-bg, #fff)'/>`,
          `<text x='${at}' y='${top + 23}' ${TYPE}>${text}</text>`,
        ];
  }
  return [
    `<text x='${at}' y='${top + 16}'>${escaped(fitting(name, 1))}</text>`,
    `<text x='${at}' y='${top + 31}' ${TYPE}>${escaped(fitting(type, SMALLER))}</text>`,
  ];
}

/** The name of a member where the document declares it, or the whole line. */
function placeOf({ name, file, line = 0 }: Part, struct: Struct, source: Source): Range[] {
  const start = file === undefined ? undefined : source.position(file, line, 1);
  if (!start || line === 0) return [];
  const text = source.line(start.line);
  // On one line with the struct it stands after the struct's own name.
  const own = /[\p{L}\p{N}_$]*$/u.exec(struct.name.replace(/<.*/, ""))?.[0] ?? "";
  const after = line === struct.line ? Math.max(0, text.indexOf(own)) : 0;
  const found = new RegExp(
    `(?<![\\p{L}\\p{N}_$])${name.replaceAll("$", "\\$")}(?=\\s*[;,=:{[)])`,
    "u",
  );
  const at = /^[\p{L}\p{N}_$]+$/u.test(name) ? text.slice(after).search(found) : -1;
  const [from, to] =
    at < 0
      ? [text.length - text.trimStart().length, text.trimEnd().length]
      : [after + at, after + at + name.length];
  return [{ start: { ...start, character: from }, end: { ...start, character: to } }];
}

/** The output `layout`. */
export function layouts(ir: string, source: Source, isOwn: (file: string) => boolean): Item[] {
  const structs = structsOf(ir, isOwn);
  if (structs.length === 0) return [note("The program declares no struct, class or union.")];
  const rest = structs.length - MAX_STRUCTS;
  return [
    ...structs.slice(0, MAX_STRUCTS).map((one) => draw(one, source)),
    ...(rest > 0 ? [note(`${count(rest, "more type")} not shown.`)] : []),
  ];
}
