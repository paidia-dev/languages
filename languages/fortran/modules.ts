/**
 * Compiles the modules that Fortran has itself (`iso_fortran_env`, `ieee_arithmetic`), from Flang's
 * sources, with the Flang that reads them. Run by modules/languages/_fortran/toolchain.nix:
 *
 *   node languages/fortran/modules.ts <out-dir> <flang.wasm> <LLVM's source>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Compiler } from "./compiler.ts";

const [out, flang, source] = process.argv.slice(2);
if (!out || !flang || !source) throw new Error("usage: modules.ts <out-dir> <flang.wasm> <source>");

const RUNTIME = "flang-rt/lib/runtime";
const NUMBERS = "flang/include/flang/Runtime/magic-numbers.h";
/** Each after those it uses. */
const NAMES = [
  ...["__fortran_builtins", "__fortran_type_info", "__fortran_ieee_exceptions"],
  ...["iso_c_binding", "iso_fortran_env_impl", "iso_fortran_env"],
  ...["ieee_exceptions", "ieee_arithmetic", "ieee_features"],
];

const read = (path: string) => new Uint8Array(readFileSync(path));
const compiler = new Compiler(await WebAssembly.compile(read(flang)));
compiler.add(NUMBERS, read(join(source, NUMBERS)));
for (const name of NAMES) {
  const path = `${RUNTIME}/${name}.f90`;
  const text = readFileSync(join(source, path), "utf8");
  const ran = await compiler.flang({ text }, ["-cpp", "-D__wasm32__=1", "-fsyntax-only"], path);
  const made = compiler.modules();
  if (!ran.ok || made.length === 0) throw new Error(`${name}: ${ran.stderr}`);
  for (const [file, content] of made) {
    compiler.add(`modules/${file}`, content);
    writeFileSync(join(out, file), content);
  }
}
