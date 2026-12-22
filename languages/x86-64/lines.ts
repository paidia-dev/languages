/**
 * The line of the text each instruction comes from, out of the table that NASM
 * writes for debuggers: the section `.debug_line` of DWARF, version 2 to 4
 * (dwarfstd.org, §6.2 of version 4).
 */

/** The first address of each row of the table, and its line, counted from 1. */
export type Rows = Map<number, number>;

class Reader {
  readonly #view: DataView;
  at = 0;
  constructor(bytes: Uint8Array) {
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8(): number {
    return this.#view.getUint8(this.at++);
  }
  s8(): number {
    return this.#view.getInt8(this.at++);
  }
  u16(): number {
    this.at += 2;
    return this.#view.getUint16(this.at - 2, true);
  }
  u32(): number {
    this.at += 4;
    return this.#view.getUint32(this.at - 4, true);
  }
  u64(): number {
    this.at += 8;
    return Number(this.#view.getBigUint64(this.at - 8, true));
  }
  uleb(): number {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = this.u8();
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
  }
  sleb(): number {
    let value = 0;
    for (let shift = 0; ; ) {
      const byte = this.u8();
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if (byte < 0x80) return byte & 0x40 ? value - 2 ** shift : value;
    }
  }
}

/** The rows of all tables in `section`, whose addresses are those of the program. */
export function rows(section: Uint8Array): Rows {
  const found: Rows = new Map();
  const reader = new Reader(section);
  while (reader.at + 4 <= section.length) {
    const size = reader.u32();
    const end = reader.at + size;
    const version = reader.u16();
    const program = reader.u32();
    const start = reader.at + program;
    const smallest = reader.u8();
    if (version >= 4) reader.u8();
    reader.u8();
    const lineBase = reader.s8();
    const lineRange = reader.u8();
    const opcodeBase = reader.u8();
    const lengths = Array.from({ length: opcodeBase - 1 }, () => reader.u8());
    reader.at = start;

    let address = 0;
    let line = 1;
    const row = () => {
      // The last row of an address counts; NASM writes none for a line without code.
      found.set(address, line);
    };
    while (reader.at < end) {
      const opcode = reader.u8();
      if (opcode >= opcodeBase) {
        const adjusted = opcode - opcodeBase;
        address += Math.floor(adjusted / lineRange) * smallest;
        line += lineBase + (adjusted % lineRange);
        row();
      } else if (opcode === 0) {
        const next = reader.uleb() + reader.at;
        const extended = reader.u8();
        if (extended === 1) {
          // The end of a run of code: no instruction is there.
          address = 0;
          line = 1;
        } else if (extended === 2) {
          address = reader.u64();
          // NASM leaves out the row of the first line where code starts on line 1.
          row();
        }
        reader.at = next;
      } else if (opcode === 1) row();
      else if (opcode === 2) address += reader.uleb() * smallest;
      else if (opcode === 3) line += reader.sleb();
      else if (opcode === 8) address += Math.floor((255 - opcodeBase) / lineRange) * smallest;
      else if (opcode === 9) address += reader.u16();
      else for (let i = 0; i < (lengths[opcode - 1] ?? 0); i++) reader.uleb();
    }
    reader.at = end;
  }
  return found;
}
