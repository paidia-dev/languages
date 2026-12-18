/**
 * Trims an unpacked class path to what a program compiles against: the classes under the given
 * package prefixes, and every class their signatures name, transitively. The compiler reads a
 * Java class's non-private members, their types, its supertypes, inner classes and
 * annotations; a class one of those names must be there, or the compiler reports a "bad
 * symbolic reference". Code inside method bodies is not read, so what it alone uses goes.
 * Run by modules/languages/scala.nix on rt.jar:
 *
 *   node languages/scala/classpath.ts <dir> <prefix>...
 *
 * Deletes every other `.class` file under <dir>, and prints how many it kept.
 */
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ACC_PRIVATE = 0x0002;

/** The class names (`java/lang/String`) a descriptor or generic signature names. */
export function namesIn(descriptor: string): string[] {
  return [...descriptor.matchAll(/L([^;<.]+)[;<.]/g)].map((m) => m[1] as string);
}

/** The classes a class file's signatures name: supertypes, non-private members, annotations. */
export function referencedClasses(bytes: Uint8Array): Set<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  const u1 = () => view.getUint8(at++);
  const u2 = () => {
    const v = view.getUint16(at);
    at += 2;
    return v;
  };
  const u4 = () => {
    const v = view.getUint32(at);
    at += 4;
    return v;
  };
  const count = u2();
  const utf8: (string | undefined)[] = [];
  const classIndex: number[] = [];
  const decoder = new TextDecoder();
  for (let i = 1; i < count; i++) {
    const tag = u1();
    if (tag === 1) {
      const length = u2();
      utf8[i] = decoder.decode(bytes.subarray(at, at + length));
      at += length;
    } else if (tag === 7) classIndex[i] = u2();
    else if (tag === 5 || tag === 6) {
      at += 8;
      i++;
    } else if (tag === 15) at += 3;
    else if (tag === 8 || tag === 16 || tag === 19 || tag === 20) at += 2;
    else if (tag === 3 || tag === 4 || (tag >= 9 && tag <= 12) || tag === 17 || tag === 18) at += 4;
    else throw new Error(`a constant of tag ${tag}`);
  }
  const found = new Set<string>();
  const className = (index: number) => {
    const name = utf8[classIndex[index] ?? 0];
    if (name === undefined) return;
    if (name.startsWith("[")) for (const n of namesIn(name)) found.add(n);
    else found.add(name);
  };
  const descriptor = (index: number) => {
    for (const n of namesIn(utf8[index] ?? "")) found.add(n);
  };
  const elementValue = (): void => {
    const tag = String.fromCharCode(u1());
    if (tag === "e") {
      descriptor(u2());
      u2();
    } else if (tag === "c") descriptor(u2());
    else if (tag === "@") annotation();
    else if (tag === "[") {
      const n = u2();
      for (let i = 0; i < n; i++) elementValue();
    } else u2();
  };
  const annotation = (): void => {
    descriptor(u2());
    const pairs = u2();
    for (let i = 0; i < pairs; i++) {
      u2();
      elementValue();
    }
  };
  const attributes = (read: boolean, self?: number) => {
    const n = u2();
    for (let i = 0; i < n; i++) {
      const name = utf8[u2()];
      const length = u4();
      const end = at + length;
      if (read) {
        if (name === "Signature") descriptor(u2());
        else if (name === "Exceptions") {
          const k = u2();
          for (let j = 0; j < k; j++) className(u2());
        } else if (name === "RuntimeVisibleAnnotations" || name === "RuntimeInvisibleAnnotations") {
          const k = u2();
          for (let j = 0; j < k; j++) annotation();
        } else if (name === "InnerClasses" && self !== undefined) {
          const k = u2();
          for (let j = 0; j < k; j++) {
            const inner = u2();
            const outer = u2();
            u2();
            u2();
            if (outer === self || inner === self) {
              className(inner);
              if (outer !== 0) className(outer);
            }
          }
        }
      }
      at = end;
    }
  };
  u2();
  const self = u2();
  const superclass = u2();
  if (superclass !== 0) className(superclass);
  const interfaces = u2();
  for (let i = 0; i < interfaces; i++) className(u2());
  for (const _members of [0, 1]) {
    const n = u2();
    for (let i = 0; i < n; i++) {
      const access = u2();
      u2();
      const desc = u2();
      const kept = (access & ACC_PRIVATE) === 0;
      if (kept) descriptor(desc);
      attributes(kept);
    }
  }
  attributes(true, self);
  return found;
}

function classFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) =>
    f.endsWith(".class"),
  );
}

if (import.meta.main) {
  const [dir, ...prefixes] = process.argv.slice(2);
  if (!dir || prefixes.length === 0) throw new Error("usage: classpath.ts <dir> <prefix>...");
  const files = new Set(classFiles(dir).map((f) => f.slice(0, -".class".length)));
  const kept = new Set<string>();
  const queue = [...files].filter((f) => prefixes.some((p) => f.startsWith(p)));
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (kept.has(name) || !files.has(name)) continue;
    kept.add(name);
    for (const n of referencedClasses(readFileSync(join(dir, `${name}.class`))))
      if (!kept.has(n)) queue.push(n);
  }
  for (const name of files) if (!kept.has(name)) rmSync(join(dir, `${name}.class`));
  console.log(`kept ${kept.size} of ${files.size} classes`);
}
