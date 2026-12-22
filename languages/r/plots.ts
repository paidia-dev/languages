/**
 * The pages that R draws, taken from where its device writes them: a directory whose files are kept nowhere.
 * R's `svg()` opens a file when a page begins and writes it when the page is done, at the next page or when
 * the device is closed.
 */
import type { Node, NodeSystem } from "./files.ts";

interface Page {
  node: Node;
  /** Its text so far, in this stream. */
  decoder?: TextDecoder;
  text?: string;
}

const EINVAL = 28;
const ENOENT = 44;

/** Mounts the directory `path`, whose files go to `page`: at first with no text, then with all of it. */
export function pictures(
  fs: NodeSystem,
  path: string,
  page: (name: string, svg: string | undefined) => void,
): void {
  const time = new Date(0);
  const getattr = (node: Node) => ({
    dev: 2,
    ino: 1,
    mode: node.mode,
    nlink: 1,
    uid: 0,
    gid: 0,
    rdev: 0,
    size: 0,
    atime: time,
    mtime: time,
    ctime: time,
    blksize: 4096,
    blocks: 0,
  });
  const file = { getattr, setattr() {} };
  const stream = {
    open(stream: Page) {
      stream.decoder = new TextDecoder();
      stream.text = "";
      page(stream.node.name, undefined);
    },
    write(stream: Page, buffer: Uint8Array, offset: number, length: number): number {
      stream.text += (stream.decoder as TextDecoder).decode(
        buffer.subarray(offset, offset + length),
        { stream: true },
      );
      return length;
    },
    llseek(): number {
      throw new fs.ErrnoError(EINVAL);
    },
    close(stream: Page) {
      const text = `${stream.text}${(stream.decoder as TextDecoder).decode()}`;
      if (text !== "") page(stream.node.name, text);
    },
  };
  const directory = {
    getattr,
    setattr() {},
    lookup() {
      throw new fs.ErrnoError(ENOENT);
    },
    readdir: () => [".", ".."],
    mknod(parent: Node, name: string, mode: number) {
      const node = fs.createNode(parent, name, mode, 0);
      node.node_ops = file;
      node.stream_ops = stream;
      return node;
    },
    unlink() {},
  };
  fs.mkdirTree(path);
  fs.mount(
    {
      mount() {
        const top = fs.createNode(null, "/", 0o040777, 0);
        top.node_ops = directory;
        top.stream_ops = {};
        return top;
      },
    },
    {},
    path,
  );
}

/** A picture that a program saved as a file, as SVG; nothing for a file of another kind. */
export function savedPicture(name: string, read: () => Uint8Array): string | undefined {
  if (/\.svg$/i.test(name)) return new TextDecoder().decode(read());
  if (!/\.png$/i.test(name)) return undefined;
  const bytes = read();
  if (bytes.length < 24) return undefined;
  // The header names the size first.
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  const [width, height] = [header.getUint32(16), header.getUint32(20)];
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" href="data:image/png;base64,${btoa(binary)}"/></svg>`;
}
