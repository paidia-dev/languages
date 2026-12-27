/** What the package's checks share (./verify.ts, ./lsp.check.ts). */
import type { Range } from "@paidia/protocol";

/** Says how each expectation went; `finish` ends the check with what failed. */
export function expecting() {
  let failed = 0;
  return {
    expect(name: string, condition: boolean, detail: () => string) {
      if (condition) console.log(`ok   ${name}`);
      else {
        failed++;
        console.log(`FAIL ${name}\n${detail()}`);
      }
    },
    finish() {
      if (failed === 0) return;
      console.log(`${failed} failed`);
      process.exit(1);
    },
  };
}

/** The range of `needle`'s first occurrence in `code`. */
export function select(code: string, needle: string): Range {
  const at = code.indexOf(needle);
  if (at < 0) throw new Error(`no ${needle} in the program`);
  const position = (offset: number) => {
    const before = code.slice(0, offset).split("\n");
    return { line: before.length - 1, character: (before.at(-1) ?? "").length };
  };
  return { start: position(at), end: position(at + needle.length) };
}
