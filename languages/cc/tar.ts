/**
 * The files of a tar archive (`ustar`): how the headers and libraries reach the workers, one
 * archive for both languages and one more for C++ (modules/languages/cc.nix).
 */

const text = (bytes: Uint8Array) => {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
};

/** Each regular file of `archive`: its path, and its bytes (a view into the archive). */
export function* untar(archive: Uint8Array): Generator<[path: string, content: Uint8Array]> {
  for (let at = 0; archive[at]; ) {
    const field = (offset: number, length: number) =>
      text(archive.subarray(at + offset, at + offset + length));
    const size = Number.parseInt(field(124, 12), 8);
    const type = field(156, 1);
    const prefix = field(345, 155);
    const path = (prefix ? `${prefix}/` : "") + field(0, 100);
    at += 512;
    if (type === "0" || type === "") yield [path, archive.subarray(at, at + size)];
    at += Math.ceil(size / 512) * 512;
  }
}
