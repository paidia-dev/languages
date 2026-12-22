/**
 * What the build reads of a Scala library's jar, and the two files it makes of one
 * (./libraries.ts): what programs compile against, and what they are linked with.
 */
import { crc32, inflateRawSync } from "node:zlib";
import { joinZips } from "./zip.ts";

/** The files of a zip file, by path. */
export function readZip(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const files = new Map<string, Uint8Array>();
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("it is not a zip file");
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const [method, size] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true)];
    const [name, extra, comment] = [28, 30, 32].map((n) => view.getUint16(at + n, true)) as [
      number,
      number,
      number,
    ];
    const path = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name));
    const file = view.getUint32(at + 42, true);
    const start = file + 30 + view.getUint16(file + 26, true) + view.getUint16(file + 28, true);
    const data = zip.subarray(start, start + size);
    if (!path.endsWith("/")) files.set(path, method === 0 ? data : inflateRawSync(data));
    at += 46 + name + extra + comment;
  }
  return files;
}

/** A zip file of `files`, not compressed: its transfer is, which a compressed file would keep from it. */
export function writeZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const each = [...files]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, data]) => {
      const name = new TextEncoder().encode(path);
      // What the header beside the file and the one in the directory share: 1 January 1980, no flags.
      const shared = new DataView(new ArrayBuffer(26));
      shared.setUint16(0, 20, true);
      shared.setUint16(8, 0x21, true);
      shared.setUint32(10, crc32(data), true);
      shared.setUint32(14, data.length, true);
      shared.setUint32(18, data.length, true);
      shared.setUint16(22, name.length, true);
      const common = new Uint8Array(shared.buffer);
      const file = Buffer.concat([Buffer.from("PK\x03\x04"), common, name, data]);
      const entry = Buffer.concat([
        Buffer.from("PK\x01\x02\x14\0"),
        common,
        new Uint8Array(14),
        name,
      ]);
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, 1, true);
      end.setUint16(10, 1, true);
      end.setUint32(12, entry.length, true);
      end.setUint32(16, file.length, true);
      return Uint8Array.from(Buffer.concat([file, entry, new Uint8Array(end.buffer)]));
    });
  return Buffer.concat(joinZips(each));
}

/** The file of TASTy that holds the class `path`: `a/B$C.class` is in `a/B.tasty`. */
export function ownerOf(path: string, has: (tasty: string) => boolean): string | undefined {
  for (let end = path.lastIndexOf("."); end > path.lastIndexOf("/") + 1; ) {
    const tasty = `${path.slice(0, end)}.tasty`;
    if (has(tasty)) return tasty;
    end = path.lastIndexOf("$", end - 1);
  }
  return undefined;
}

export interface Split {
  /** The types and inline code, which programs compile against: TASTy, and classes without one. */
  types: Map<string, Uint8Array>;
  /** The code, which programs are linked with: Scala.js's IR. */
  code: Map<string, Uint8Array>;
}

/** The two parts of a library's files. A class whose TASTy is there says nothing more. */
export function split(files: ReadonlyMap<string, Uint8Array>): Split {
  const of = (test: (path: string) => boolean) =>
    new Map([...files].filter(([path]) => !path.startsWith("META-INF/") && test(path)));
  return {
    types: of(
      (path) =>
        path.endsWith(".tasty") ||
        (path.endsWith(".class") && ownerOf(path, (tasty) => files.has(tasty)) === undefined),
    ),
    code: of((path) => path.endsWith(".sjsir")),
  };
}

/** The version of the format of a TASTy file: `[28, 9]` is Scala 3.9's. */
export function tastyVersion(tasty: Uint8Array): [major: number, minor: number] {
  let at = 4;
  const natural = () => {
    let value = 0;
    for (;;) {
      const byte = tasty[at++] ?? 0x80;
      value = value * 128 + (byte & 0x7f);
      if (byte & 0x80) return value;
    }
  };
  return [natural(), natural()];
}

/** The packages of the files, without those inside another: `a/b/C.tasty` is of `a.b`. */
export function packagesOf(paths: Iterable<string>): string[] {
  const all = new Set([...paths].map((path) => path.replace(/\/?[^/]*$/, "").replaceAll("/", ".")));
  const inside = (name: string) => [...all].some((other) => name.startsWith(`${other}.`));
  return [...all].filter((name) => name !== "" && !inside(name)).sort();
}
