/**
 * Writes `class-names.json` for the editors of Java and Scala (class-names.ts): the public classes of
 * the class path that a program is compiled against, with what follows the name of each. Run by the
 * workers' builds:
 *
 *   node languages/class-names-gen.ts java <class-names.json> <sdk.bin> <the JDK's files, a line each>
 *   node languages/class-names-gen.ts scala <class-names.json> <scala-runtime-ir.zip> <jar>…
 *
 * `sdk.bin` is TeaVM's form: class files, each after its name and its length. A class of TeaVM's own that
 * stands in one of Java's packages is left out: the JDK does not have it. The jars are stored
 * without compression (modules/languages/scala.nix). Of the JDK's classes Scala gets those that
 * Scala.js can link: the ones in its IR.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { ClassNames, Member } from "./class-names.ts";
import { constants, Reader, readSignature } from "./java/bytecode.ts";

const [language, out, first, ...jars] = process.argv.slice(2);
if (!out || !first || (language !== "java" && language !== "scala"))
  throw new Error("usage: class-names-gen.ts java|scala <class-names.json> <file>…");

const PUBLIC = 1;
const STATIC = 8;
const FINAL = 16;
const SYNTHETIC = 0x1000;
/** LSP's kinds of an item. */
const KIND = { method: 2, class: 7, interface: 8, module: 9, property: 10, enum: 13, constant: 21 };

/** The files of a zip in which they are stored as they are, or their names alone. */
function* entries(zip: Uint8Array): Generator<[name: string, bytes: Uint8Array]> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const [size, name, extra, comment] = [
      view.getUint32(at + 20, true),
      view.getUint16(at + 28, true),
      view.getUint16(at + 30, true),
      view.getUint16(at + 32, true),
    ];
    const local = view.getUint32(at + 42, true);
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    yield [
      new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name)),
      zip.subarray(from, from + size),
    ];
    at += 46 + name + extra + comment;
  }
}

function* sdk(bytes: Uint8Array): Generator<[name: string, bytes: Uint8Array]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at < bytes.length; ) {
    const name = at + 2 + view.getUint16(at);
    const from = name + 4;
    const end = from + view.getUint32(name);
    yield [new TextDecoder().decode(bytes.subarray(at + 2, name)), bytes.subarray(from, end)];
    at = end;
  }
}

interface ClassFile {
  flags: number;
  /** What it extends: its class, then its interfaces. */
  parents: string[];
  /** `isErased`: compiled from generic code, and without its types. */
  members: {
    isMethod: boolean;
    flags: number;
    name: string;
    /** Its parameters' types without their arguments, by which one replaces another. */
    takes: string;
    signature: string;
    isErased: boolean;
  }[];
}

function readClass(bytes: Uint8Array): ClassFile {
  const read = new Reader(bytes);
  read.at = 8;
  const pool = constants(read);
  const text = (index: number) => {
    const constant = pool[index];
    return constant?.tag === "utf8" ? constant.text : "";
  };
  const classAt = (index: number) => {
    const constant = pool[index];
    return constant?.tag === "name" ? text(constant.index) : "";
  };
  const flags = read.u2();
  read.at += 2;
  const parents = [classAt(read.u2())];
  for (let n = read.u2(); n > 0; n--) parents.push(classAt(read.u2()));
  const members: ClassFile["members"] = [];
  for (const isMethod of [false, true])
    for (let n = read.u2(); n > 0; n--) {
      const [flags, name, signature] = [read.u2(), text(read.u2()), text(read.u2())];
      const isErased = /L(?!java\/lang\/String;)/.test(signature);
      const takes = signature.slice(0, signature.indexOf(")") + 1);
      const member = { isMethod, flags, name, takes, signature, isErased };
      for (let k = read.u2(); k > 0; k--) {
        const attribute = text(read.u2());
        const size = read.u4();
        const end = read.at + size;
        if (attribute === "Signature") {
          member.signature = text(read.u2());
          member.isErased = false;
        }
        read.at = end;
      }
      members.push(member);
    }
  return { flags, parents, members };
}

/** Types without their packages. */
const short = (type: string) =>
  type.replace(/\b(?:[a-z]\w*\.)+(?=[A-Z])/g, "").replace(/\$(?=\w)/g, ".");
const SCALA: Record<string, string> = { void: "Unit", Object: "Any", char: "Char", int: "Int" };
const inScala = (type: string): string =>
  short(type)
    .replace(/ extends /g, " <: ")
    .replace(/((?:[\w.]|<[^<>]*>)+)\[\]/g, "Array<$1>")
    .replace(
      /\b(?:void|Object|char|int|boolean|byte|short|long|float|double)\b/g,
      (word) => SCALA[word] ?? word.charAt(0).toUpperCase() + word.slice(1),
    )
    .replaceAll("<", "[")
    .replaceAll(">", "]")
    .replaceAll(" [: ", " <: ")
    .replace(/\$(?=\W|$)/g, ".type")
    .replace(/Function0\[([^[\]]*)\]/g, "() => $1")
    .replace(/Function1\[([^[\],]*), ([^[\]]*)\]/g, "$1 => $2");

function detailOf({ isMethod, name, signature }: ClassFile["members"][number]): string {
  const { parameters, takes, types } = readSignature(signature);
  const result = types[0] ?? "";
  if (language === "java")
    return isMethod
      ? short(`${parameters && `${parameters} `}${result} ${name}(${takes.join(", ")})`)
      : short(`${result} ${name}`);
  const list = takes.length > 0 ? `(${takes.map(inScala).join(", ")})` : "";
  return `${name}${inScala(parameters)}${list}: ${inScala(result)}`;
}

/** The Scala library's classes by their names, for what an object inherits. */
const files = new Map<string, ClassFile>();

/** The members of an object: its own, then those of all that it extends but `Object`. */
function* inherited(
  file: ClassFile,
  seen = new Set<string>(),
): Generator<ClassFile["members"][number]> {
  yield* file.members;
  for (const name of file.parents) {
    const parent = files.get(name);
    if (!parent || seen.has(name)) continue;
    seen.add(name);
    yield* inherited(parent, seen);
  }
}

/** What follows the name of a class: its members of those names, one for all of a name. */
function membersOf(file: ClassFile, isObject: boolean): Member[] {
  const found = new Map<string, { kind: number; detail: string; more: number }>();
  /** The name and the parameters of each, which a parent may have too. */
  const known = new Set<string>();
  for (const member of isObject ? inherited(file) : file.members) {
    const { flags, name, isMethod } = member;
    const isStatic = (flags & STATIC) !== 0;
    if (
      !(flags & PUBLIC) ||
      flags & SYNTHETIC ||
      isStatic === isObject ||
      !/^[a-zA-Z]\w*$/.test(name)
    )
      continue;
    if (isObject && (!isMethod || /^(?:writeReplace|readResolve|hashCode|equals)$/.test(name)))
      continue;
    const form = `${name}${member.takes}`;
    if (known.has(form)) continue;
    known.add(form);
    const first = found.get(name);
    if (first) first.more++;
    else {
      const kind = isMethod ? KIND.method : flags & FINAL ? KIND.constant : KIND.property;
      // Scala's compiler copies a trait's methods without their types: better none than wrong ones.
      const detail = isObject && member.isErased ? "" : detailOf(member);
      found.set(name, { kind, detail, more: 0 });
    }
  }
  return [...found].map(
    ([name, { kind, detail, more }]): Member => [
      name,
      kind,
      more === 0 || detail === "" ? detail : `${detail} (+${more} overload${more > 1 ? "s" : ""})`,
    ],
  );
}

const kindOf = (flags: number) =>
  flags & 0x4000 ? KIND.enum : flags & 0x200 ? KIND.interface : KIND.class;

const names: ClassNames = { packages: {}, aliases: {} };
const add = (path: string, kind: number, members: Member[]) => {
  const cut = path.lastIndexOf("/");
  const inside = path.slice(cut + 1).replaceAll("$", ".");
  const pack = path.slice(0, cut).replaceAll("/", ".");
  names.packages[pack] ??= {};
  names.packages[pack][inside] ??= [kind, []];
  const known = names.packages[pack][inside];
  // A Scala class and its object have one name.
  known[1].push(...members.filter(([name]) => !known[1].some(([k]) => k === name)));
};

/** Not for programs: the classes without a name, and what a library keeps to itself. */
const isInternal = (name: string) => /\$\d|\$\$|\/(?:impl|internal|runtime)\//.test(name);
const isJdk = (name: string) => /^javax?\//.test(name) && !isInternal(name);
if (language === "java") {
  const jdk = new Set(readFileSync(jars[0] ?? "", "utf8").split(/\s+/));
  for (const [name, bytes] of sdk(gunzipSync(readFileSync(first)))) {
    if (!jdk.has(`classes/${name}`) || !isJdk(name)) continue;
    const file = readClass(bytes);
    if (file.flags & PUBLIC) add(name.slice(0, -6), kindOf(file.flags), membersOf(file, false));
  }
} else {
  const linked = new Set(
    [...entries(readFileSync(first))].map(([name]) => name.replace(/\.sjsir$/, "")),
  );
  const all = jars.flatMap((jar) => [...entries(readFileSync(jar))]);
  for (const [entry, bytes] of all)
    if (/^scala\/.*\.class$/.test(entry)) files.set(entry.slice(0, -6), readClass(bytes));
  for (const [entry, bytes] of all) {
    const name = entry.replace(/\.class$/, "");
    if (name === entry) continue;
    const isJava = isJdk(name);
    if (isJava ? !linked.has(name) : !/^scala\/(?!.*\$[a-z])/.test(name) || isInternal(name))
      continue;
    const file = files.get(name) ?? readClass(bytes);
    if (!(file.flags & PUBLIC)) continue;
    if (isJava) add(name, kindOf(file.flags), membersOf(file, false));
    // `scala.math` is a package, and an object of that name for what stands in it alone.
    else if (name === "scala/package$") {
      // Its names are the aliases.
    } else if (name.endsWith("/package$"))
      add(name.slice(0, -9), KIND.module, membersOf(file, true));
    else if (name.endsWith("$")) add(name.slice(0, -1), KIND.module, membersOf(file, true));
    else if (!name.endsWith("/package")) add(name, kindOf(file.flags), []);
    // `List` is `scala.List`, a value that is `scala.collection.immutable.List`.
    if (name === "scala/package$" || name === "scala/Predef$")
      for (const { name: alias, signature } of file.members) {
        const object = /^\(\)L(scala\/[\w/]+)\$;$/.exec(signature)?.[1];
        if (object && /^[A-Z]\w*$/.test(alias)) names.aliases[alias] = object.replaceAll("/", ".");
      }
  }
}

if (language === "scala")
  for (const [pack, name, member] of [
    ["scala.collection.immutable", "Seq", "fill"],
    ["scala.util", "Random", "nextInt"],
  ] as const)
    if (!names.packages[pack]?.[name]?.[1].some(([known]) => known === member))
      throw new Error(`${pack}.${name} has no ${member}`);
const count = Object.values(names.packages).reduce((n, all) => n + Object.keys(all).length, 0);
if (count < 400) throw new Error(`only ${count} classes`);
writeFileSync(out, JSON.stringify(names));
console.log(`${count} classes in ${Object.keys(names.packages).length} packages`);
