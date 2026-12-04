/**
 * Interface packs: the .cmi, .cmti and .cmt files Merlin reads, in a few
 * binary files the language server's loader puts into js_of_ocaml's pseudo
 * file system (../lsp.ts). A pack is a run of entries, each
 *
 *     u16 name length | u32 data length | name (UTF-8) | data
 *
 * with little-endian lengths. Why: embedded in a script, a file takes 2.5
 * times its size, and a host may refuse a file over a size limit
 * (the framework's docs/protocol.md §1).
 *
 *   node pack.ts <out-dir> <max-pack-bytes> <file>...
 *
 * writes `<out-dir>/cmis-<n>.bin`, each at most the limit (a file larger than it
 * gets a pack of its own). A later file replaces an earlier one of the same name.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

export interface PackEntry {
  name: string;
  data: Uint8Array;
}

const HEADER = 6;

const encoder = new TextEncoder();

/** One pack: the entries in order. */
export function pack(entries: readonly PackEntry[]): Uint8Array {
  const named = entries.map((e) => ({ name: encoder.encode(e.name), data: e.data }));
  const size = named.reduce((n, e) => n + HEADER + e.name.length + e.data.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  for (const { name, data } of named) {
    if (name.length > 0xffff) throw new Error("a pack entry's name is too long");
    view.setUint16(at, name.length, true);
    view.setUint32(at + 2, data.length, true);
    out.set(name, at + HEADER);
    out.set(data, at + HEADER + name.length);
    at += HEADER + name.length + data.length;
  }
  return out;
}

/** The entries of a pack; each `data` is a view into `bytes`. */
export function unpack(bytes: Uint8Array): PackEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries: PackEntry[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + HEADER > bytes.length) throw new Error("a pack ends inside an entry's header");
    const nameLength = view.getUint16(at, true);
    const dataLength = view.getUint32(at + 2, true);
    const dataAt = at + HEADER + nameLength;
    if (dataAt + dataLength > bytes.length) throw new Error("a pack ends inside an entry");
    entries.push({
      name: decoder.decode(bytes.subarray(at + HEADER, dataAt)),
      data: bytes.subarray(dataAt, dataAt + dataLength),
    });
    at = dataAt + dataLength;
  }
  return entries;
}

/** Splits the entries, in order, into packs of at most `limit` bytes. */
export function split(entries: readonly PackEntry[], limit: number): PackEntry[][] {
  const groups: PackEntry[][] = [];
  let current: PackEntry[] = [];
  let size = 0;
  for (const entry of entries) {
    const own = HEADER + encoder.encode(entry.name).length + entry.data.length;
    if (current.length > 0 && size + own > limit) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(entry);
    size += own;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

const CHUNK = 0x2000;

/** A string with one character (0 to 255) for each byte, as js_of_ocaml holds a file. */
export function byteString(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(at, at + CHUNK)));
  }
  return parts.join("");
}

if (import.meta.main) {
  const [dir, limit, ...files] = process.argv.slice(2);
  if (!dir || !limit || files.length === 0) {
    console.error("usage: pack.ts <out-dir> <max-pack-bytes> <file>...");
    process.exit(2);
  }
  const byName = new Map<string, PackEntry>();
  for (const file of files) {
    const name = basename(file);
    byName.delete(name);
    byName.set(name, { name, data: readFileSync(file) });
  }
  mkdirSync(dir, { recursive: true });
  split([...byName.values()], Number(limit)).forEach((group, i) => {
    writeFileSync(join(dir, `cmis-${i}.bin`), pack(group));
  });
}
