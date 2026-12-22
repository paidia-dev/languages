/**
 * What lld says when it makes no program, or none that can start, for the reader. A function or
 * variable that is declared and never defined gets the place where the code first uses it, which lld
 * does not know: LLVM's IR of the same text names both.
 */
import type { Range } from "@paidia/protocol";
import { useInIr } from "./listing.ts";
import type { Source } from "./source.ts";
import { MISMATCH } from "./toolchain.ts";

const UNDEFINED = /^wasm-ld: error: .*?undefined symbol: (.+)$/;

export interface LinkerError {
  message: string;
  /** Where the code uses what is missing: "main.c:3:10", and the same if it is in the document. */
  place?: string;
  range?: Range;
}

/**
 * The errors in lld's text `said`. `compiler` is its text with the names the compiler gives
 * (`-no-demangle`), `ir` clang's IR of the source with its lines.
 */
export function linkerErrors(
  said: string,
  compiler: string,
  ir: string,
  source: Source,
): LinkerError[] {
  // Lines that start with `>>>` belong to the error before them.
  const errors = (text: string) => text.trimEnd().split(/\n(?=wasm-ld: )/);
  const names = errors(compiler);
  const all = new Map<string, LinkerError>();
  for (const [i, error] of errors(said).entries()) {
    // Each use is an error to lld: the first is enough.
    const name = UNDEFINED.exec(error)?.[1];
    if (all.has(name ?? error)) continue;
    if (MISMATCH.test(error))
      all.set(error, {
        message: "main has one parameter: it takes none, or both `int argc, char *argv[]`",
      });
    else if (name === undefined)
      all.set(error, {
        message: error
          .replace(/^wasm-ld: (?:error: |warning: )?/, "")
          .replace(/\/sysroot\/\S*\//g, ""),
      });
    else if (name === "main")
      all.set(name, { message: "there is no function main, where a program starts" });
    else {
      const symbol = UNDEFINED.exec(names[i] ?? "")?.[1] ?? name;
      const use = useInIr(ir, source, symbol);
      const at = use && source.position(use.name, use.line, use.column ?? 1);
      const why = name.startsWith("vtable for ")
        ? "a virtual function of the class is declared, but not defined"
        : "declared, but defined neither here nor in the libraries";
      all.set(name, {
        message: `undefined symbol: ${name} (${why})`,
        ...(use ? { place: `${use.name}:${use.line}:${use.column}` } : {}),
        ...(at ? { range: source.token(at) } : {}),
      });
    }
  }
  return [...all.values()];
}
