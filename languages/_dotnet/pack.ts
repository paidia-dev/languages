/**
 * Many files as one: a WebAssembly module with nothing in it but a custom section for each file,
 * named after it. A web server compresses `.wasm` files with Brotli and keeps files of its own
 * endings only with gzip; for .NET's assemblies that is a third of the download.
 */
const HEADER = [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

function leb(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  do {
    bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0));
    rest = Math.floor(rest / 128);
  } while (rest > 0);
  return bytes;
}

/** The files as one module, in the order given. */
export function pack(files: Iterable<[name: string, bytes: Uint8Array]>): Uint8Array {
  const parts: Uint8Array[] = [Uint8Array.from(HEADER)];
  for (const [name, bytes] of files) {
    const title = new TextEncoder().encode(name);
    const head = [...leb(title.length), ...title];
    parts.push(Uint8Array.from([0, ...leb(head.length + bytes.length), ...head]), bytes);
  }
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** The files of a module `pack` made, as views of its bytes. */
export function unpack(module: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let at = HEADER.length;
  const number = () => {
    let value = 0;
    for (let shift = 1; ; shift *= 128) {
      const byte = module[at++] ?? 0;
      value += (byte & 0x7f) * shift;
      if (byte < 0x80) return value;
    }
  };
  while (at < module.length) {
    if (module[at++] !== 0) throw new Error("not a pack: a section that is not a file");
    const length = number();
    const end = at + length;
    const size = number();
    const name = new TextDecoder().decode(module.subarray(at, at + size));
    files.set(name, module.subarray(at + size, end));
    at = end;
  }
  return files;
}
