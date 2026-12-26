/**
 * Lists class files as `javap -c -p` does: each class with its fields and methods, and each
 * method's instructions, with the source line each comes from (JVM specification, chapters 4
 * and 6). The module javac runs in has no javap. `bytecode.check.ts` compares the instructions
 * with the JDK's own javap.
 */

/** A method as the class file declares it: `main`, `([Ljava/lang/String;)V`, its access flags. */
export interface ClassMethod {
  name: string;
  descriptor: string;
  flags: number;
  /** The first line of its code (from 0). */
  line?: number;
  /** Its annotations that a program can read, by their classes, each with its `value` if a text. */
  annotations: Map<string, string | undefined>;
}

/** One listing: its text, and per instruction the listing's line and the source's (from 0). */
export interface Listing {
  /** The class's name, `pkg.Name`. */
  name: string;
  text: string;
  /** `SourceFile` of the class, `Main.java`. */
  file: string | undefined;
  /** The class's access flags. */
  flags: number;
  annotations: ClassMethod["annotations"];
  methods: ClassMethod[];
  lines: { line: number; source: number }[];
}

// The instructions from 0 to 201, each with the form of its operands after a colon: `b` and `s`
// a signed byte or short, `l` a local, `c` a constant, `C` a two-byte constant, `o` and `O` a
// branch; the rest are read by name.
const OPCODES = (
  "nop aconst_null iconst_m1 iconst_0 iconst_1 iconst_2 iconst_3 iconst_4 iconst_5 lconst_0 " +
  "lconst_1 fconst_0 fconst_1 fconst_2 dconst_0 dconst_1 bipush:b sipush:s ldc:c ldc_w:C " +
  "ldc2_w:C iload:l lload:l fload:l dload:l aload:l iload_0 iload_1 iload_2 iload_3 lload_0 " +
  "lload_1 lload_2 lload_3 fload_0 fload_1 fload_2 fload_3 dload_0 dload_1 dload_2 dload_3 " +
  "aload_0 aload_1 aload_2 aload_3 iaload laload faload daload aaload baload caload saload " +
  "istore:l lstore:l fstore:l dstore:l astore:l istore_0 istore_1 istore_2 istore_3 lstore_0 " +
  "lstore_1 lstore_2 lstore_3 fstore_0 fstore_1 fstore_2 fstore_3 dstore_0 dstore_1 dstore_2 " +
  "dstore_3 astore_0 astore_1 astore_2 astore_3 iastore lastore fastore dastore aastore " +
  "bastore castore sastore pop pop2 dup dup_x1 dup_x2 dup2 dup2_x1 dup2_x2 swap iadd ladd " +
  "fadd dadd isub lsub fsub dsub imul lmul fmul dmul idiv ldiv fdiv ddiv irem lrem frem drem " +
  "ineg lneg fneg dneg ishl lshl ishr lshr iushr lushr iand land ior lor ixor lxor iinc i2l " +
  "i2f i2d l2i l2f l2d f2i f2l f2d d2i d2l d2f i2b i2c i2s lcmp fcmpl fcmpg dcmpl dcmpg " +
  "ifeq:o ifne:o iflt:o ifge:o ifgt:o ifle:o if_icmpeq:o if_icmpne:o if_icmplt:o if_icmpge:o " +
  "if_icmpgt:o if_icmple:o if_acmpeq:o if_acmpne:o goto:o jsr:o ret:l tableswitch lookupswitch " +
  "ireturn lreturn freturn dreturn areturn return getstatic:C putstatic:C getfield:C " +
  "putfield:C invokevirtual:C invokespecial:C invokestatic:C invokeinterface invokedynamic " +
  "new:C newarray anewarray:C arraylength athrow checkcast:C instanceof:C monitorenter " +
  "monitorexit wide multianewarray ifnull:o ifnonnull:o goto_w:O jsr_w:O"
)
  .split(" ")
  .map((entry) => {
    const [name = "", operand = ""] = entry.split(":");
    return { name, operand };
  });

const ARRAY_TYPES = ["boolean", "char", "float", "double", "byte", "short", "int", "long"];

// The access flags that are written, in javap's order, by what they are on.
const CLASS_FLAGS = { public: 1, final: 16, abstract: 0x400 };
const MEMBER_FLAGS = { public: 1, private: 2, protected: 4, static: 8, final: 16 };
const FIELD_FLAGS = { ...MEMBER_FLAGS, volatile: 0x40, transient: 0x80 };
const METHOD_FLAGS = {
  ...MEMBER_FLAGS,
  synchronized: 0x20,
  native: 0x100,
  abstract: 0x400,
  strictfp: 0x800,
};
const VARARGS = 0x80;
const INTERFACE = 0x200;

/** One entry of the constant pool: its tag, and what it holds. */
type Constant =
  | { tag: "utf8"; text: string }
  | { tag: "number"; kind: "int" | "float" | "long" | "double"; text: string }
  | { tag: "name"; kind: string; index: number }
  | { tag: "pair"; kind: string; first: number; second: number };

/** The kinds of the constants that name one other entry, and of those that name two. */
const NAMES: Record<number, string> = {
  7: "class",
  8: "String",
  16: "MethodType",
  19: "Module",
  20: "Package",
};
const PAIRS: Record<number, string> = {
  9: "Field",
  10: "Method",
  11: "InterfaceMethod",
  12: "NameAndType",
  17: "Dynamic",
  18: "InvokeDynamic",
};

export class Reader {
  at = 0;
  private readonly view: DataView;
  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  /** Moves past `size` bytes, and gives where they start. */
  private next(size: number): number {
    this.at += size;
    return this.at - size;
  }
  u1 = () => this.view.getUint8(this.next(1));
  s1 = () => this.view.getInt8(this.next(1));
  u2 = () => this.view.getUint16(this.next(2));
  s2 = () => this.view.getInt16(this.next(2));
  s4 = () => this.view.getInt32(this.next(4));
  u4 = () => this.view.getUint32(this.next(4));
  s8 = () => this.view.getBigInt64(this.next(8));
  f4 = () => this.view.getFloat32(this.next(4));
  f8 = () => this.view.getFloat64(this.next(8));
  /** Java's modified UTF-8: each UTF-16 unit on its own, zero in two bytes. */
  text(length: number): string {
    let out = "";
    const end = this.at + length;
    while (this.at < end) {
      const a = this.u1();
      if (a < 0x80) out += String.fromCharCode(a);
      else if ((a & 0xe0) === 0xc0)
        out += String.fromCharCode(((a & 0x1f) << 6) | (this.u1() & 0x3f));
      else {
        const b = this.u1();
        out += String.fromCharCode(((a & 0x0f) << 12) | ((b & 0x3f) << 6) | (this.u1() & 0x3f));
      }
    }
    return out;
  }
}

/** A floating constant as Java prints one: always with a point or an exponent. */
function floating(value: number, single: boolean): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
  if (Object.is(value, -0)) return "-0.0";
  // The shortest digits that read back as the same value, two at least.
  let text = value.toExponential();
  if (single || !text.includes("."))
    for (let digits = 1; digits <= 8; digits++) {
      text = value.toExponential(digits);
      const same = Number(text);
      if ((single ? Math.fround(same) : same) === value) break;
    }
  const size = Math.abs(value);
  if (size === 0 || (size >= 1e-3 && size < 1e7)) {
    const plain = String(Number(text));
    return plain.includes(".") ? plain : `${plain}.0`;
  }
  const [mantissa, exponent] = text.split("e");
  return `${mantissa}E${Number(exponent)}`;
}

export function constants(read: Reader): (Constant | undefined)[] {
  const count = read.u2();
  const pool: (Constant | undefined)[] = [undefined];
  while (pool.length < count) {
    const tag = read.u1();
    if (tag === 1) pool.push({ tag: "utf8", text: read.text(read.u2()) });
    else if (tag === 3) pool.push({ tag: "number", kind: "int", text: `${read.s4()}` });
    else if (tag === 4)
      pool.push({ tag: "number", kind: "float", text: `${floating(read.f4(), true)}f` });
    // A long or a double takes two entries.
    else if (tag === 5)
      pool.push({ tag: "number", kind: "long", text: `${read.s8()}l` }, undefined);
    else if (tag === 6)
      pool.push(
        { tag: "number", kind: "double", text: `${floating(read.f8(), false)}d` },
        undefined,
      );
    else if (NAMES[tag] !== undefined)
      pool.push({ tag: "name", kind: NAMES[tag], index: read.u2() });
    else if (PAIRS[tag] !== undefined)
      pool.push({ tag: "pair", kind: PAIRS[tag], first: read.u2(), second: read.u2() });
    else if (tag === 15)
      pool.push({ tag: "pair", kind: "MethodHandle", first: read.u1(), second: read.u2() });
    else throw new Error(`constant ${pool.length}: unknown tag ${tag}`);
  }
  return pool;
}

const escaped = (text: string) =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a string may hold them.
  text.replace(/[\\"'\u0000-\u001f\u007f-\u009f]/g, (c) => {
    const short: Record<string, string> = { "\n": "n", "\r": "r", "\t": "t", "\b": "b", "\f": "f" };
    return /[\\"']/.test(c)
      ? `\\${c}`
      : `\\${short[c] ?? `u${c.charCodeAt(0).toString(16).padStart(4, "0")}`}`;
  });

const PRIMITIVES: Record<string, string> = {
  B: "byte",
  C: "char",
  D: "double",
  F: "float",
  I: "int",
  J: "long",
  S: "short",
  V: "void",
  Z: "boolean",
};

/** What a descriptor or a `Signature` attribute says (chapter 4.7.9.1): Java's own notation. */
interface Signature {
  /** `<T extends java.lang.Comparable<T>>`, or empty. */
  parameters: string;
  /** A method's parameters; empty for a class and a field. */
  takes: string[];
  /** A field's type; a method's result; a class's superclass, then its interfaces. */
  types: string[];
  /** The exceptions that are type variables or generic. */
  throws: string[];
}

export function readSignature(text: string): Signature {
  let at = 0;
  const until = (stops: string) => {
    const from = at;
    while (!stops.includes(text.charAt(at))) at++;
    return text.slice(from, at);
  };
  const args = (): string => {
    if (text[at] !== "<") return "";
    at++;
    const list: string[] = [];
    while (text[at] !== ">") {
      const wildcard = text.charAt(at);
      if ("*+-".includes(wildcard)) at++;
      if (wildcard === "*") list.push("?");
      else if (wildcard === "+") list.push(`? extends ${type()}`);
      else if (wildcard === "-") list.push(`? super ${type()}`);
      else list.push(type());
    }
    at++;
    return `<${list.join(", ")}>`;
  };
  const type = (): string => {
    const tag = text.charAt(at++);
    if (tag === "[") return `${type()}[]`;
    if (tag === "T") {
      const name = until(";");
      at++;
      return name;
    }
    if (tag !== "L") return PRIMITIVES[tag] ?? tag;
    let name = until("<;.").replaceAll("/", ".") + args();
    while (text[at] === ".") {
      at++;
      name += `.${until("<;.")}${args()}`;
    }
    at++;
    return name;
  };
  let parameters = "";
  if (text[at] === "<") {
    at++;
    const list: string[] = [];
    while (text[at] !== ">") {
      const name = until(":");
      const bounds: string[] = [];
      while (text[at] === ":") {
        at++;
        // An interface as the first bound leaves the class's place empty.
        if (text[at] !== ":") bounds.push(type());
      }
      const known = bounds.length === 1 && bounds[0] === "java.lang.Object" ? [] : bounds;
      list.push(name + (known.length > 0 ? ` extends ${known.join(" & ")}` : ""));
    }
    at++;
    parameters = `<${list.join(", ")}>`;
  }
  const takes: string[] = [];
  if (text[at] === "(") {
    at++;
    while (text[at] !== ")") takes.push(type());
    at++;
  }
  const types: string[] = [];
  while (at < text.length && text[at] !== "^") types.push(type());
  const throws: string[] = [];
  while (text[at] === "^") {
    at++;
    throws.push(type());
  }
  return { parameters, takes, types, throws };
}

export function listClass(bytes: Uint8Array): Listing {
  const read = new Reader(bytes);
  if (read.u4() !== 0xcafebabe) throw new Error("not a class file");
  read.at += 4;
  const pool = constants(read);

  const utf8 = (index: number): string => {
    const c = pool[index];
    return c?.tag === "utf8" ? c.text : "";
  };
  const named = (index: number): string => {
    const c = pool[index];
    return c?.tag === "name" ? utf8(c.index) : "";
  };
  // The class's own name goes unsaid in a comment, as javap leaves it.
  let own = "";
  const quoted = (name: string) => (/^[\w$/]+$/.test(name) ? name : `"${name}"`);
  const describe = (index: number): string => {
    const c = pool[index];
    if (c === undefined) return "";
    if (c.tag === "utf8") return c.text;
    if (c.tag === "number") return c.text;
    if (c.tag === "name")
      return c.kind === "String" ? escaped(utf8(c.index)) : quoted(utf8(c.index));
    const second = describe(c.second);
    if (c.kind === "NameAndType") return `${quoted(utf8(c.first))}:${utf8(c.second)}`;
    if (c.kind.endsWith("Dynamic")) return `#${c.first}:${second}`;
    if (c.kind === "MethodHandle") return second;
    const owner = named(c.first);
    return owner === own ? second : `${quoted(owner)}.${second}`;
  };
  const comment = (index: number) => {
    const c = pool[index];
    return c === undefined || c.tag === "utf8" ? "" : `${c.kind} ${describe(index)}`;
  };

  const lines: string[] = [];
  const mapped: Listing["lines"] = [];
  const methods: ClassMethod[] = [];

  const modifiers = (names: Record<string, number>, flags: number) =>
    Object.entries(names)
      .filter(([, bit]) => flags & bit)
      .map(([name]) => `${name} `)
      .join("");

  /** Reads attributes, giving each to `take` by name; what it does not read is skipped. */
  const attributes = (take: (name: string) => void) => {
    for (let left = read.u2(); left > 0; left--) {
      const name = utf8(read.u2());
      const length = read.u4();
      const end = read.at + length;
      take(name);
      read.at = end;
    }
  };

  const instruction = (start: number): string => {
    const pc = read.at - start;
    const opcode = OPCODES[read.u1()];
    if (opcode === undefined) throw new Error(`unknown instruction at ${pc}`);
    const { name, operand } = opcode;
    const constant = (index: number, more = "") =>
      `${`#${index}${more}`.padEnd(19)}// ${comment(index)}`;
    const rest = (): string => {
      switch (operand) {
        case "b":
          return `${read.s1()}`;
        case "s":
          return `${read.s2()}`;
        case "l":
          return `${read.u1()}`;
        case "c":
          return constant(read.u1());
        case "C":
          return constant(read.u2());
        case "o":
          return `${pc + read.s2()}`;
        case "O":
          return `${pc + read.s4()}`;
      }
      switch (name) {
        case "iinc":
          return `${read.u1()}, ${read.s1()}`;
        case "newarray":
          return ` ${ARRAY_TYPES[read.u1() - 4] ?? "?"}`;
        case "invokeinterface": {
          const index = read.u2();
          const count = read.u1();
          read.at++;
          return constant(index, `,  ${count}`);
        }
        case "invokedynamic": {
          const index = read.u2();
          read.at += 2;
          return constant(index, ",  0");
        }
        case "multianewarray": {
          const index = read.u2();
          return constant(index, `,  ${read.u1()}`);
        }
        case "tableswitch":
        case "lookupswitch": {
          while ((read.at - start) % 4 !== 0) read.at++;
          const otherwise = pc + read.s4();
          const cases: [number, number][] = [];
          let title: string;
          if (name === "tableswitch") {
            const low = read.s4();
            const high = read.s4();
            title = `${low} to ${high}`;
            for (let key = low; key <= high; key++) cases.push([key, pc + read.s4()]);
          } else {
            const count = read.s4();
            title = `${count}`;
            for (let i = 0; i < count; i++) cases.push([read.s4(), pc + read.s4()]);
          }
          const arms = cases.map(([key, to]) => `${`${key}`.padStart(24)}: ${to}`);
          return [
            `{ // ${title}`,
            ...arms,
            `${"default".padStart(24)}: ${otherwise}`,
            "    }",
          ].join("\n");
        }
      }
      return "";
    };
    if (name === "wide") {
      const wide = OPCODES[read.u1()]?.name ?? "?";
      const local = read.u2();
      const by = wide === "iinc" ? `, ${read.s2()}` : "";
      return `${`${pc}`.padStart(8)}: ${`${wide}_w`.padEnd(13)} ${local}${by}`;
    }
    return `${`${pc}`.padStart(8)}: ${name.padEnd(13)} ${rest()}`.trimEnd();
  };

  /** Reads a method's code, and gives its first line. */
  const code = (): number | undefined => {
    read.at += 4;
    const length = read.u4();
    const start = read.at;
    const at = new Map<number, number>();
    lines.push("    Code:");
    while (read.at < start + length) {
      at.set(read.at - start, lines.length);
      lines.push(...instruction(start).split("\n"));
    }
    const handlers = read.u2();
    if (handlers > 0) lines.push("      Exception table:", "         from    to  target type");
    for (let i = 0; i < handlers; i++) {
      const [from, to, target] = [read.u2(), read.u2(), read.u2()];
      const caught = read.u2();
      const columns = [from, to, target].map((n) => `${n}`.padStart(6)).join("");
      lines.push(`       ${columns}   ${caught === 0 ? "any" : `Class ${named(caught)}`}`);
    }
    const table: [number, number][] = [];
    attributes((name) => {
      if (name !== "LineNumberTable") return;
      for (let left = read.u2(); left > 0; left--) table.push([read.u2(), read.u2()]);
    });
    table.sort(([a], [b]) => a - b);
    for (const [pc, line] of at) {
      const source = table.findLast(([from]) => from <= pc)?.[1];
      if (source !== undefined) mapped.push({ line, source: source - 1 });
    }
    return table[0] && table[0][1] - 1;
  };

  /** Reads the value of an annotation's element (chapter 4.7.16.1), and gives it if it is a text. */
  const element = (): string | undefined => {
    const tag = String.fromCharCode(read.u1());
    if (tag === "s") return utf8(read.u2());
    if (tag === "@") annotation();
    else if (tag === "[") for (let left = read.u2(); left > 0; left--) element();
    else read.at += tag === "e" ? 4 : 2;
    return undefined;
  };
  const annotation = (): [string, string | undefined] => {
    const type = readSignature(utf8(read.u2())).types[0] ?? "";
    let value: string | undefined;
    for (let left = read.u2(); left > 0; left--) {
      const name = utf8(read.u2());
      const said = element();
      if (name === "value") value = said;
    }
    return [type, value];
  };

  /** The attribute `RuntimeVisibleAnnotations`. */
  const visible = (): ClassMethod["annotations"] =>
    new Map(Array.from({ length: read.u2() }, annotation));

  /** A field's or a method's attributes: the generic signature, what it throws, where its code is. */
  const member = (descriptor: string) => {
    let signature = descriptor;
    let throws: string[] = [];
    let codeAt: number | undefined;
    let annotations: ClassMethod["annotations"] = new Map();
    attributes((name) => {
      if (name === "Signature") signature = utf8(read.u2());
      else if (name === "Code") codeAt = read.at;
      else if (name === "RuntimeVisibleAnnotations") annotations = visible();
      else if (name === "Exceptions")
        for (let left = read.u2(); left > 0; left--) throws.push(dotted(named(read.u2())));
    });
    const said = readSignature(signature);
    if (said.throws.length > 0) throws = said.throws;
    return { ...said, throws, codeAt, annotations };
  };

  const dotted = (name: string) => name.replaceAll("/", ".");
  const access = read.u2();
  own = named(read.u2());
  const parent = named(read.u2());
  let supers = [parent];
  for (let left = read.u2(); left > 0; left--) supers.push(named(read.u2()));
  supers = supers.map(dotted);
  const isInterface = (access & INTERFACE) !== 0;
  // Its generic form is among the attributes at the end.
  lines.push("");

  for (let left = read.u2(); left > 0; left--) {
    const flags = read.u2();
    const name = utf8(read.u2());
    const { types } = member(utf8(read.u2()));
    lines.push(`  ${modifiers(FIELD_FLAGS, flags)}${types[0]} ${name};`);
  }

  for (let left = read.u2(); left > 0; left--) {
    const flags = read.u2();
    const name = utf8(read.u2());
    const descriptor = utf8(read.u2());
    const { parameters, takes, types, throws, codeAt, annotations } = member(descriptor);
    const method: ClassMethod = { name, descriptor, flags, annotations };
    methods.push(method);
    if (flags & VARARGS) takes.push((takes.pop() ?? "").replace(/\[\]$/, "..."));
    const isDefault =
      isInterface &&
      !(flags & (METHOD_FLAGS.abstract | METHOD_FLAGS.static | METHOD_FLAGS.private));
    const said =
      name === "<clinit>"
        ? "static {}"
        : [
            modifiers(METHOD_FLAGS, flags),
            isDefault ? "default " : "",
            parameters === "" ? "" : `${parameters} `,
            name === "<init>" ? dotted(own) : `${types[0]} ${name}`,
            `(${takes.join(", ")})`,
            throws.length > 0 ? ` throws ${throws.join(", ")}` : "",
          ].join("");
    if (lines.length > 1) lines.push("");
    lines.push(`  ${said};`);
    if (codeAt !== undefined) {
      const after = read.at;
      read.at = codeAt;
      const line = code();
      if (line !== undefined) method.line = line;
      read.at = after;
    }
  }
  lines.push("}");

  let file: string | undefined;
  let annotations: ClassMethod["annotations"] = new Map();
  let parameters = "";
  // As javap has them: without a space where the class has no generic form.
  let comma = ",";
  attributes((name) => {
    if (name === "SourceFile") file = utf8(read.u2());
    else if (name === "RuntimeVisibleAnnotations") annotations = visible();
    else if (name === "Signature") {
      const said = readSignature(utf8(read.u2()));
      parameters = said.parameters;
      supers = said.types;
      comma = ", ";
    }
  });
  const [superclass = "", ...interfaces] = supers;
  lines[0] = [
    `${modifiers(CLASS_FLAGS, isInterface ? access & ~CLASS_FLAGS.abstract : access)}${isInterface ? "interface" : "class"} ${dotted(own)}${parameters}`,
    ...(isInterface || superclass === "java.lang.Object" ? [] : [`extends ${superclass}`]),
    ...(interfaces.length > 0
      ? [`${isInterface ? "extends" : "implements"} ${interfaces.join(comma)}`]
      : []),
    "{",
  ].join(" ");
  return {
    name: dotted(own),
    text: `${lines.join("\n")}\n`,
    file,
    flags: access,
    annotations,
    methods,
    lines: mapped,
  };
}
