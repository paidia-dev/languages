/**
 * What lld says of a program it cannot link, in the words of the text: a function that nothing
 * defines, or one the C library defines with other types. lld only warns of the second, and puts
 * a trap in the call's place.
 */
import type { Range } from "@paidia/protocol";
import { definitions, mask, type Source } from "./text.ts";

export interface LinkerError {
  message: string;
  place: string;
  range?: Range;
}

/** Where the text declares a name, and as what. */
function placeOf(source: Source, name: string): { place: string; range?: Range; declared: string } {
  const at = definitions(source.lines.join("\n")).find(
    (d) => d.name === name || d.name === `@"${name.slice(1)}"`,
  );
  if (!at) return { place: "", declared: "" };
  const place = source.place(at.range.start.line + source.before, at.range);
  return { place, range: at.range, declared: at.text };
}

/** `wide`: the text is one for a 64-bit machine. */
export function linkerErrors(said: string, source: Source, wide: boolean): LinkerError[] {
  const all = new Map<string, LinkerError>();
  const lines = said.trimEnd().split("\n");
  const code = mask(source.text);
  for (const [i, line] of lines.entries()) {
    const missing = /undefined symbol: (\S+)/.exec(line)?.[1];
    const other = /function signature mismatch: (\S+)/.exec(line)?.[1];
    // glibc's `div` has a name of its own here (runtime/program.c).
    const symbol = (missing ?? other)?.replace(/^__playground_/, "");
    if (symbol === undefined) {
      if (/^wasm-ld: error: /.test(line)) all.set(line, { message: line.slice(16), place: "" });
      continue;
    }
    if (all.has(symbol)) continue;
    // "/wide/libc.a(rename.o): undefined symbol: __syscall_renameat".
    const by = /\((\w+)\.o\): undefined symbol: /.exec(line)?.[1];
    if (by) {
      const { declared, ...at } = placeOf(source, `@${by}`);
      all.set(symbol, {
        message: `the C library's \`${by}\` asks the system for something that a program does not have here (\`${symbol.replace(/^_*(?:syscall_|emscripten_)?/, "")}\`).`,
        ...at,
      });
      continue;
    }
    const { declared, ...at } = placeOf(source, `@${symbol}`);
    if (missing !== undefined) {
      const more = /^_R|^_ZN.*17h[0-9a-f]{16}E$/.test(symbol)
        ? " It is of Rust's library."
        : /^_Z|^__(?:cxa|gxx)_/.test(symbol)
          ? " It is of C++'s library."
          : /^__\w+_chk$/.test(symbol)
            ? " clang writes it with `-D_FORTIFY_SOURCE`: compile with `-U_FORTIFY_SOURCE`."
            : declared
              ? ""
              : " LLVM makes a call of it for an instruction of the text.";
      all.set(symbol, {
        message: `nothing defines \`@${symbol}\`: neither the text nor the C library.${more}`,
        ...at,
      });
      continue;
    }
    // ">>> defined as (i32) -> i32 in …libc.a(puts.o)": the library's own is the one not in main.o.
    const types = lines.slice(i + 1, i + 3).find((l) => !/\bmain\.o\b/.test(l));
    const library = /defined as (.+?) in /.exec(types ?? "")?.[1];
    all.set(symbol, {
      message: `the C library has \`@${symbol}\` with other types than \`${declared.replace(/^declare\s+/, "")}\`.${
        library
          ? ` In WebAssembly's words, where a pointer is an ${wide ? "i64" : "i32"}, its type is \`${library}\`.`
          : ""
      }${!wide && /\bi64\b/.test(code) ? " A `long` and a `size_t` are an i32 for this text's machine." : ""}`,
      ...at,
    });
  }
  return [...all.values()];
}
