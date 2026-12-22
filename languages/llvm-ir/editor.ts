/**
 * What the editor says of a word and offers at a place: LLVM's language reference (reference.ts),
 * the words it has no entry for (glossary.ts), and the names of the text (text.ts) with the types
 * LLVM gives them (reader.ts).
 */
import type { Position } from "@paidia/protocol";
import type { CompletionItem } from "@paidia/worker";
import { GLOSSARY } from "./glossary.ts";
import type { Checked } from "./reader.ts";
import type { Entry, Reference } from "./reference.ts";
import { type Definition, definitions, isCode, mask, visible, wordAt } from "./text.ts";

/** LSP's completion item kinds. */
const KIND: Record<Definition["kind"] | "instruction" | "word", number> = {
  function: 3,
  global: 6,
  type: 22,
  argument: 6,
  value: 6,
  block: 18,
  attributes: 9,
  metadata: 9,
  instruction: 14,
  word: 14,
};
const WHAT: Record<Definition["kind"], string> = {
  function: "A function of the module.",
  global: "A variable of the module: the name is its address.",
  type: "A type of the module.",
  argument: "A parameter.",
  value: "A value: it is defined here, once.",
  block: "A basic block.",
  attributes: "A group of attributes.",
  metadata: "Metadata.",
};

const COMPARE = {
  icmp: ["eq", "ne", "slt", "sle", "sgt", "sge", "ult", "ule", "ugt", "uge", "samesign"],
  fcmp: [
    ...["oeq", "one", "olt", "ole", "ogt", "oge", "ord"],
    ...["ueq", "une", "ult", "ule", "ugt", "uge", "uno", "true", "false"],
  ],
};
const TYPES = [
  ...["i1", "i8", "i16", "i32", "i64", "i128", "ptr", "float", "double", "half", "bfloat"],
  ...["fp128", "void", "label", "metadata", "token"],
];
const CONSTANTS = ["true", "false", "null", "zeroinitializer", "poison", "undef", "splat"];
/** The words that may follow an instruction's name. */
const FLAGS: [RegExp, string[]][] = [
  [/^(?:add|sub|mul|shl|trunc)$/, ["nuw", "nsw"]],
  [/^(?:[us]div|[la]shr)$/, ["exact"]],
  [/^or$/, ["disjoint"]],
  [/^(?:zext|uitofp)$/, ["nneg"]],
  [/^getelementptr$/, ["inbounds", "nusw", "nuw"]],
  [
    /^(?:f(?:add|sub|mul|div|rem|neg|cmp)|phi|select|call)$/,
    ["fast", "nnan", "ninf", "nsz", "arcp", "contract", "afn", "reassoc"],
  ],
  [/^(?:load|store)$/, ["volatile", "atomic"]],
  [
    /^(?:load|store|fence|cmpxchg|atomicrmw)$/,
    ["unordered", "monotonic", "acquire", "release", "acq_rel", "seq_cst", "syncscope"],
  ],
  [
    /^atomicrmw$/,
    [
      "xchg",
      "add",
      "sub",
      "and",
      "nand",
      "or",
      "xor",
      "max",
      "min",
      "umax",
      "umin",
      "fadd",
      "fsub",
    ],
  ],
];
const BEFORE_CALL = ["tail", "musttail", "notail"];
const TOP = [
  ...["define", "declare", "target triple", "target datalayout", "source_filename"],
  ...["attributes"],
];
const GLOBALS = ["global", "constant", "alias", "type", "unnamed_addr", "thread_local", "external"];
/** Functions of the C library a program often declares. */
const LIBRARY = [
  ...["i32 @printf(ptr, ...)", "i32 @puts(ptr)", "i32 @putchar(i32)", "i32 @getchar()"],
  ...["i32 @scanf(ptr, ...)", "ptr @malloc(i64)", "void @free(ptr)", "i64 @strlen(ptr)"],
  ...["i32 @atoi(ptr)", "void @exit(i32)", "void @abort()"],
];

const fence = (code: string) => `\`\`\`llvm-ir\n${code}\n\`\`\``;

const integer = (name: string) => {
  const bits = /^i(\d+)$/.exec(name)?.[1];
  return bits
    ? `A whole number of ${bits} ${bits === "1" ? "bit, a truth value" : "bits"}. The type has no sign: the instruction says whether it takes one, as \`sdiv\` and \`udiv\` do.`
    : undefined;
};

/** An intrinsic function is named with its types: `llvm.memcpy.p0.p0.i64`. */
function intrinsic(name: string, { intrinsics }: Reference): Entry | undefined {
  for (
    let known = name.replace(/^@/, "");
    known.includes(".");
    known = known.replace(/\.[^.]*$/, "")
  )
    if (intrinsics[known]) return intrinsics[known];
  return undefined;
}

const entry = ({ syntax, text }: Entry) => (syntax ? `${fence(syntax)}\n${text}` : text);

/** What is said of a word that is no name of the text. */
function meaning(word: string, before: string, reference: Reference): string | undefined {
  const { instructions, words } = reference;
  const known = Object.hasOwn(instructions, word) ? instructions[word] : undefined;
  // `atomicrmw add` names an operation, no instruction.
  if (known && !/\batomicrmw\b[^,]*$/.test(before)) return entry(known);
  if (Object.hasOwn(GLOSSARY, word)) return GLOSSARY[word];
  return Object.hasOwn(words, word) ? words[word] : integer(word);
}

/** The type of a name, from LLVM: of a local one, in the function of its line. */
function typeOf(checked: Checked, { name, kind, within }: Definition): string | undefined {
  if (kind === "function") return checked.functions?.find((f) => f.name === name)?.type;
  if (kind === "global") return checked.globals?.find(([global]) => global === name)?.[1];
  const start = within?.[0] ?? -1;
  return checked.functions
    ?.find(({ range }) => range && range[0] <= start && start <= range[2])
    ?.values.find(([value]) => value === name)?.[1];
}

export function hover(
  text: string,
  position: Position,
  reference: Reference,
  checked: Checked,
): string | null {
  const word = wordAt(text, position);
  if (!word) return null;
  const { name, before } = word;
  if (!/^[%@!#$]/.test(name)) return meaning(name, before, reference) ?? null;
  const known = name.startsWith("@llvm.") ? intrinsic(name, reference) : undefined;
  if (known) return entry(known);
  const found = visible(definitions(text), position.line).find((d) => d.name === name);
  const type = found && typeOf(checked, found);
  if (!found) {
    // A value without a name has none in the text: `%0` for a parameter.
    const unnamed = checked.functions
      ?.find(({ range }) => range && range[0] <= position.line && position.line <= range[2])
      ?.values.find(([value]) => value === name);
    return unnamed ? `${fence(`${unnamed[1]} ${name}`)}\nA parameter without a name.` : null;
  }
  const { kind } = found;
  // A definition says what it is; a parameter's line is the whole function's.
  const shown = kind === "argument" ? `${type ?? ""} ${name}`.trim() : found.text;
  const has = type && kind === "value" ? `Of type \`${type}\`. ` : "";
  return `${fence(shown)}\n${has}${WHAT[kind]}`;
}

export function completion(
  text: string,
  position: Position,
  reference: Reference,
  checked: Checked,
): CompletionItem[] {
  if (!isCode(text, position)) return [];
  const code = mask(text).split(/\r\n|\r|\n/);
  const line = code[position.line] ?? "";
  // What is typed of the word: a name with a sign, "llvm.mem", "i3".
  const typed = /[%@!#$]?[-\w$.]*$/.exec(line.slice(0, position.character))?.[0] ?? "";
  const start = { ...position, character: position.character - typed.length };
  const before = line.slice(0, start.character);
  const range = { start, end: position };
  const item = (label: string, kind: number, detail?: string, about?: string): CompletionItem => ({
    label,
    kind,
    textEdit: { range, newText: label },
    ...(detail ? { detail } : {}),
    ...(about ? { documentation: { kind: "markdown", value: about } } : {}),
  });
  const words = (names: string[]) =>
    names.map((name) => item(name, KIND.word, undefined, meaning(name, "", reference)));

  const names = (allowed: (d: Definition) => boolean) => [
    ...new Map(
      visible(definitions(text), position.line)
        // The name being typed defines itself.
        .filter(
          ({ range: { start: at } }) => at.line !== start.line || at.character !== start.character,
        )
        .filter(allowed)
        .map((d) => [d.name, item(d.name, KIND[d.kind], typeOf(checked, d) ?? d.text)]),
    ).values(),
  ];
  if (typed.startsWith("%")) {
    if (/\blabel\s+$/.test(before)) return names(({ kind }) => kind === "block");
    return names(({ kind }) => /^(?:argument|value|type)$/.test(kind));
  }
  if (typed.startsWith("@")) {
    const called = /\b(?:call|invoke|declare)\b/.test(before);
    return [
      ...names(({ kind }) => kind === "function" || kind === "global"),
      ...(called && typed.startsWith("@llvm")
        ? Object.entries(reference.intrinsics).map(([name, { syntax, text: about }]) =>
            item(`@${name}`, KIND.function, syntax, about),
          )
        : []),
    ];
  }
  if (/^[#!$]/.test(typed)) return names(({ name }) => name[0] === typed[0]);

  const inside = visible(definitions(text), position.line).some(
    ({ within }) => within && within[0] < position.line,
  );
  const all = [...before.matchAll(/[%@!#$]?[-\w$.]+/g)].map(([word]) => word);
  if (!inside) {
    if (before.trim() === "")
      return [
        ...words(TOP),
        ...LIBRARY.map((declared) => item(`declare ${declared}`, KIND.function, "the C library")),
      ];
    if (/^\s*[%@]/.test(before)) return words([...GLOBALS, ...TYPES, ...CONSTANTS]);
    if (/^\s*(?:define|declare|attributes)\b/.test(before))
      return words([...TYPES, ...Object.keys(reference.words)]);
    return words([...TYPES, ...CONSTANTS]);
  }
  // In a function: an instruction's name first, then what belongs to that one.
  const [opcode = ""] = all.filter((word) => !/^[%@]/.test(word) && !BEFORE_CALL.includes(word));
  if (/^\s*(?:%\S+\s*=\s*)?(?:(?:tail|musttail|notail)\s+)?$/.test(before))
    return [
      ...Object.entries(reference.instructions).map(([name, known]) =>
        item(name, KIND.instruction, known.syntax.split("\n")[0], known.text),
      ),
      ...words(BEFORE_CALL),
    ];
  if (opcode === "icmp" || opcode === "fcmp") {
    const predicates = COMPARE[opcode];
    if (!all.some((word) => predicates.includes(word) && word !== "samesign"))
      return words([...predicates, ...(opcode === "fcmp" ? ["fast", "nnan"] : [])]);
  }
  const flags = FLAGS.filter(([names]) => names.test(opcode)).flatMap(([, flags]) => flags);
  return words([...new Set([...flags, ...TYPES, ...CONSTANTS, "to", "align"])]);
}
