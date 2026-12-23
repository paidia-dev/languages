/** Prints a WebAssembly module in its text format, with wasm-tools' printer (./printer). */

/** The module's text: a line for each, after the offset of what it says, if it has one, and a tab. */
export type Printer = (program: Uint8Array) => string;

interface Exports {
  memory: WebAssembly.Memory;
  /** Makes room for a module of so many bytes, and says where. */
  room(length: number): number;
  /** Prints the module that is there; gives the length of the text. */
  print(): number;
  /** Where the text is. */
  text(): number;
}

export async function loadPrinter(): Promise<Printer> {
  const module = await WebAssembly.compileStreaming(fetch("printer.wasm"));
  return (program) => {
    // An instance for each: its memory goes with it.
    const { memory, room, print, text } = new WebAssembly.Instance(module)
      .exports as unknown as Exports;
    // Each call may move the memory: it is asked for after them.
    const at = room(program.length);
    new Uint8Array(memory.buffer, at, program.length).set(program);
    const length = print();
    return new TextDecoder().decode(new Uint8Array(memory.buffer, text(), length));
  };
}
