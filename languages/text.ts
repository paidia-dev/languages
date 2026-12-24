/**
 * Places in a document, for tools that count bytes of UTF-8 (those written in OCaml): JavaScript
 * and LSP count UTF-16 units.
 */
import { type Position, type Range, offsetAt, positionAt } from "@paidia/protocol";

/** A text with its offsets in bytes, in UTF-16 units and as positions. */
export class Text {
  readonly text: string;
  /** For each UTF-16 offset the bytes before it; absent when the text is ASCII, where both agree. */
  readonly #bytes: Uint32Array | undefined;

  constructor(text: string) {
    this.text = text;
    if (!/[^\0-\x7f]/.test(text)) return;
    const bytes = new Uint32Array(text.length + 1);
    let n = 0;
    for (let i = 0; i < text.length; i++) {
      bytes[i] = n;
      const c = text.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c < 0xdc00 && isLow(text.charCodeAt(i + 1))) {
        // A pair is four bytes; its second half stands at the end of them.
        n += 4;
        i++;
        bytes[i] = n;
      } else n += 3;
    }
    bytes[text.length] = n;
    this.#bytes = bytes;
  }

  /** The UTF-16 offset of a byte offset. */
  fromBytes(byte: number): number {
    const bytes = this.#bytes;
    if (!bytes) return Math.min(byte, this.text.length);
    let low = 0;
    let high = this.text.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((bytes[middle] as number) < byte) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  position(offset: number): Position {
    return positionAt(this.text, offset);
  }

  offset(position: Position): number {
    return offsetAt(this.text, position);
  }

  range(from: number, to: number): Range {
    return { start: this.position(from), end: this.position(to) };
  }
}

const isLow = (c: number): boolean => c >= 0xdc00 && c < 0xe000;
