/**
 * What is inside a language package's files, for a check that looks for something in them
 * (npm/licences.ts): the parts of a file joined, brotli, gzip and zstd streams decoded, and the members
 * of zip and tar archives, also of one inside another.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync, inflateRawSync, zstdDecompressSync } from "node:zlib";
import type { Built } from "./package.ts";

/** A file, or a member of an archive: where it is, and its bytes. */
export interface Content {
  /** `python_stdlib.zip`, or `python_stdlib.zip > json/decoder.py`. */
  path: string;
  bytes: Buffer;
}

function* zip(bytes: Buffer): Generator<Content> {
  // The directory at the end: a member written as a stream has its size nowhere else.
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("a zip archive without its directory");
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const name = bytes.readUInt16LE(at + 28);
    const path = bytes.toString("utf8", at + 46, at + 46 + name);
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const packed = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${path}: compressed by method ${method}`);
    if (!path.endsWith("/")) yield { path, bytes: method === 0 ? packed : inflateRawSync(packed) };
    at += 46 + name + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
}

function* tar(bytes: Buffer): Generator<Content> {
  const text = (from: number, length: number) =>
    bytes.toString("latin1", from, from + length).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= bytes.length && bytes[at] !== 0; ) {
    const size = Number.parseInt(text(at + 124, 12), 8) || 0;
    const kind = text(at + 156, 1);
    if (kind === "" || kind === "0")
      yield { path: text(at, 100), bytes: bytes.subarray(at + 512, at + 512 + size) };
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

/** A file and all that is in it. */
export function* unpack({ path, bytes }: Content): Generator<Content> {
  const magic = bytes.length < 4 ? 0 : bytes.readUInt32BE(0);
  if (magic >>> 8 === 0x1f8b08) return yield* unpack({ path, bytes: gunzipSync(bytes) });
  if (magic === 0x28b52ffd) return yield* unpack({ path, bytes: zstdDecompressSync(bytes) });
  const members =
    magic === 0x504b0304
      ? zip(bytes)
      : bytes.toString("latin1", 257, 262) === "ustar"
        ? tar(bytes)
        : [];
  yield { path, bytes };
  for (const member of members)
    yield* unpack({ path: `${path} > ${member.path}`, bytes: member.bytes });
}

/** The files that the workers of a package load, each once: by the hash of its content. */
export function loaded(directory: string, { manifest }: Built): Map<string, () => Content> {
  const blobs = new Map(
    readdirSync(join(directory, "cdn/blobs")).map((file) => [file.replace(/\..*/, ""), file]),
  );
  const blob = ({ hash }: { hash: string }) =>
    readFileSync(join(directory, "cdn/blobs", blobs.get(hash) ?? hash));
  return new Map(
    manifest.workers
      .flatMap(({ variants }) => variants)
      .flatMap(({ files }) => files)
      .map((file) => [
        file.hash,
        () => {
          const stored = Buffer.concat((file.parts ?? [file]).map(blob));
          // Brotli has no mark by which `unpack` could tell it: the manifest says so.
          const bytes = file.encoding === "brotli" ? brotliDecompressSync(stored) : stored;
          return { path: file.path, bytes };
        },
      ]),
  );
}
