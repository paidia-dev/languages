/**
 * What lld says of a program it cannot link, for the reader: a function or variable that is
 * declared and never defined, with the place where the code first uses it, which lld does not
 * know. LLVM's IR of the same text names both.
 */
import type { Range } from "@paidia/protocol";
import { useInIr } from "./listing.ts";
import type { Source } from "./source.ts";

const UNDEFINED = /^wasm-ld: error: .*?undefined symbol: (.+)$/;

export interface LinkerError {
  message: string;
  /** Where the code uses what is missing: "main.c:3:10", and the same in the document. */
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
  const names = compiler.trimEnd().split("\n");
  const all = new Map<string, LinkerError>();
  for (const [i, line] of said.trimEnd().split("\n").entries()) {
    // Each use is an error to lld: the first is enough.
    const name = UNDEFINED.exec(line)?.[1];
    if (all.has(name ?? line)) continue;
    if (name === undefined) all.set(line, { message: line.replace(/^wasm-ld: (?:error: )?/, "") });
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
        ...(use && at
          ? { place: `${use.name}:${use.line}:${use.column}`, range: source.token(at) }
          : {}),
      });
    }
  }
  return [...all.values()];
}
