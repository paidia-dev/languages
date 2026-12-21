/**
 * Compiles the standard library's C++ modules for the workers (`std.pcm`, `std.compat.pcm`), with
 * the clang that reads them: a compiled module is for one build of the compiler, and for the
 * options and the paths it was compiled with. Run by modules/languages/_cc/toolchain.nix, with
 * the archives the workers have and one with the modules' sources:
 *
 *   node languages/cc/modules.ts <out-dir> <llvm.wasm> <archive>...
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Toolchain } from "./toolchain.ts";

const [out, llvm, ...archives] = process.argv.slice(2);
if (!out || !llvm || archives.length === 0)
  throw new Error("usage: modules.ts <out-dir> <llvm.wasm> <archive>...");
mkdirSync(out, { recursive: true });

const read = (path: string) => new Uint8Array(readFileSync(path));
const toolchain = new Toolchain(
  "cpp",
  await WebAssembly.compile(read(llvm)),
  archives.map(read),
  async (path) => read(join(out, path)),
);
for (const name of ["std", "std.compat"]) {
  const ran = await toolchain.drive([
    // `std.compat` imports `std`. The library may use names a program may not.
    "-fmodule-file=std=std.pcm",
    "-w",
    "-Wno-reserved-module-identifier",
    "--precompile",
    `/sysroot/share/libc++/v1/${name}.cppm`,
    "-o",
    `${name}.pcm`,
  ]);
  const module = toolchain.output(`${name}.pcm`);
  if (!ran.ok || !module) throw new Error(`${name}: ${ran.stderr}`);
  writeFileSync(join(out, `${name}.pcm`), module);
}
