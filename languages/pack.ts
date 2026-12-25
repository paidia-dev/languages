/** Several files in one, for a worker that reads many small ones: Go's library, Agda's, Prolog's libraries. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Files in one: the length of the header (4 bytes, big-endian), `[[path, size], …]`, the bytes. */
export function pack(files: readonly (readonly [path: string, data: Uint8Array])[]): Uint8Array {
  const header = encoder.encode(JSON.stringify(files.map(([path, data]) => [path, data.length])));
  const start = 4 + header.length;
  const whole = new Uint8Array(files.reduce((size, [, data]) => size + data.length, start));
  new DataView(whole.buffer).setUint32(0, header.length);
  whole.set(header, 4);
  let at = start;
  for (const [, data] of files) {
    whole.set(data, at);
    at += data.length;
  }
  return whole;
}

/** The files of a pack, as views of it. */
export function unpack(whole: Uint8Array): Map<string, Uint8Array> {
  const length = new DataView(whole.buffer, whole.byteOffset).getUint32(0);
  const header = JSON.parse(decoder.decode(whole.subarray(4, 4 + length))) as [string, number][];
  let at = 4 + length;
  return new Map(
    header.map(([path, size]) => {
      at += size;
      return [path, whole.subarray(at - size, at)];
    }),
  );
}
