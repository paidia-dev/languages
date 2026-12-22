/**
 * Starts one of the modules made from LLVM (assembler.wasm, linker.wasm). They
 * call the system for nothing they need: no files, no clock, no process.
 */

/** WASI's answer to all it does not have here. */
const BADF = 8;

/** What both modules have: room for what goes in, and an answer in JSON. */
export interface Tool {
  memory: WebAssembly.Memory;
  room(size: number): number;
  run(): void;
  answer(): number;
  answerSize(): number;
  file(): number;
  fileSize(): number;
}

export function start<T extends Tool>(module: WebAssembly.Module): T {
  const wasi: Record<string, (...args: number[]) => number> = {};
  for (const { name } of WebAssembly.Module.imports(module)) wasi[name] = () => BADF;
  wasi["environ_sizes_get"] = (count = 0, size = 0) => {
    const view = new DataView(tool.memory.buffer);
    view.setUint32(count, 0, true);
    view.setUint32(size, 0, true);
    return 0;
  };
  wasi["environ_get"] = () => 0;
  const { exports } = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi });
  const tool = exports as unknown as T;
  (exports["_initialize"] as () => void)();
  return tool;
}

/** Gives the tool its input and lets it run. It may trap: then it is of no use any more. */
export function give(tool: Tool, input: Uint8Array): void {
  const room = tool.room(input.length);
  new Uint8Array(tool.memory.buffer, room, input.length).set(input);
  tool.run();
}

export const bytes = (tool: Tool, at: number, size: number) =>
  new Uint8Array(tool.memory.buffer, at, size).slice();

/** Its answer, if it gave one. */
export function answer<T>(tool: Tool): T | undefined {
  if (tool.answerSize() === 0) return undefined;
  return JSON.parse(new TextDecoder().decode(bytes(tool, tool.answer(), tool.answerSize()))) as T;
}
