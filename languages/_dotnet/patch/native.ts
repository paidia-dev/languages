/**
 * Repairs one fault of the runtime's interpreter in its WebAssembly file.
 *
 *     node native.ts <dotnet.native.wasm> <dotnet.native.js.symbols> <out.wasm>
 *
 * The interpreter optimizes a method it has run many times. `interp_reorder_bblocks` (Mono,
 * `transform-opt.c`) then copies a block that starts with a conditional branch into the blocks
 * that jump to it, and takes the last instruction of the copy for the branch. Where values lie on
 * the stack at a join, moves follow the branch in the same block: the copied branch gets no
 * target, and the program jumps to the start of the method. F#'s own compiler hangs so, at its
 * fourth compile. The repair adds the condition that is missing, as
 *
 *     if (cond_ins && !interp_next_ins (cond_ins))
 *
 * and a block with more after its branch stays where it is. `languages/csharp/checks/jumps.cs`
 * holds a method that shows the fault.
 */

import { readFileSync, writeFileSync } from "node:fs";

/** The start of the branch's case: `end`, then `bb->in_count > 0`, `bb` being local 7. */
const CASE = [0x0b, 0x20, 7, 0x41, 24, 0x6a, 0x22, 14, 0x2e, 1, 0, 0x41, 0, 0x4c, 0x0d, 0];
/** The local that holds `cond_ins` there. */
const COND_INS = 1;
const CODE = 10;
const IMPORT = 2;

function leb(value: number): number[] {
  const out: number[] = [];
  let rest = value;
  do {
    const low = rest & 0x7f;
    rest >>>= 7;
    out.push(rest ? low | 0x80 : low);
  } while (rest);
  return out;
}

/** The module with the condition added to `interp_optimize_bblocks`. */
export function repair(module: Uint8Array, symbols: string): Uint8Array {
  const index = (name: string): number => {
    const line = symbols.split("\n").find((entry) => entry.slice(entry.indexOf(":") + 1) === name);
    if (line === undefined) throw new Error(`${name} is not among the runtime's functions`);
    return Number.parseInt(line, 10);
  };
  const at = { value: 8 };
  const read = (): number => {
    let result = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = module[at.value++] ?? 0;
      result |= (byte & 0x7f) << shift;
      if (byte < 0x80) return result >>> 0;
    }
  };
  const target = index("interp_optimize_bblocks");
  const sections: { start: number; id: number; body: number; end: number }[] = [];
  while (at.value < module.length) {
    const start = at.value;
    const id = module[at.value++] ?? 0;
    const size = read();
    sections.push({ start, id, body: at.value, end: at.value + size });
    at.value += size;
  }
  const code = sections.find(({ id }) => id === CODE);
  const imports = sections.find(({ id }) => id === IMPORT);
  if (!code || !imports) throw new Error("the runtime has no code");
  at.value = code.body;
  const count = read();
  const entries = at.value;
  // Every import of the runtime is a function; its symbols count them first.
  at.value = imports.body;
  const skip = target - read();
  at.value = entries;
  for (let i = 0; i < skip; i++) {
    const size = read();
    at.value += size;
  }
  const entry = at.value;
  const size = read();
  const body = module.subarray(at.value, at.value + size);
  const places: number[] = [];
  for (let i = 0; i + CASE.length <= body.length; i++) {
    if (CASE.every((byte, k) => body[i + k] === byte)) places.push(i + 1);
  }
  const [place] = places;
  if (place === undefined || places.length > 1) {
    throw new Error(`the branch's case was found ${places.length} times: look at the patch again`);
  }
  // `if (interp_next_ins (cond_ins)) goto next_block;`: the label is the case's own `br_if 0`.
  const added = [0x20, COND_INS, 0x10, ...leb(index("interp_next_ins")), 0x0d, 0];
  const patched = [
    module.subarray(entries, entry),
    leb(size + added.length),
    body.subarray(0, place),
    added,
    body.subarray(place),
    module.subarray(at.value + size, code.end),
  ].map((part) => Buffer.from(part));
  const content = Buffer.concat([Buffer.from(leb(count)), ...patched]);
  return Buffer.concat([
    module.subarray(0, code.start),
    Buffer.from([CODE, ...leb(content.length)]),
    content,
    module.subarray(code.end),
  ]);
}

if (import.meta.main) {
  const [from, symbols, to] = process.argv.slice(2);
  if (!from || !symbols || !to) throw new Error("native.ts <wasm> <symbols> <out>");
  writeFileSync(to, repair(readFileSync(from), readFileSync(symbols, "utf8")));
}
