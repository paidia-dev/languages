/**
 * The page's tests (`check`, docs/plan.md L67) as three modules beside a `Main` that runs them
 * (./check/Runner.hs): the reader's program as `Program`, all its names exported; the tests as `Tests`,
 * which imports it; and `Test.HUnit` (./check/HUnit.hs). GHC names the first two in its messages by
 * their own files and lines, as `LINE` pragmas tell it, and the runner `Runner.hs`: the reader's program
 * has the name of the file that the driver compiles. The files beside the code are found too, after these.
 */
import HUNIT from "./check/HUnit.hs?raw";
import RUNNER from "./check/Runner.hs?raw";
import type { GhcDiagnostic } from "./messages.ts";

/** What GHC's messages call the program and the tests. */
export const CODE = "Main.hs";
export const TESTS = "Tests.hs";

/** Where they are: not beside the reader's file, whose names they would take. */
const DIR = "/tmp/check";
const PROGRAM_FILE = `${DIR}/Program.hs`;
const TESTS_FILE = `${DIR}/Tests.hs`;

/**
 * GHC looks for modules there first, then beside the code. It prints no line of the code with a message: it would take the line
 * from a file of the name that the `LINE` pragmas give, which is not the module it compiles.
 */
export const FLAGS = ["-i", `-i${DIR}`, "-i.", "-fno-diagnostics-show-caret"];

/** A message about the program, not the tests; the pragmas before its code have no `LINE` pragma yet. */
export const ofCode = ({ file }: GhcDiagnostic): boolean => file === CODE || file === PROGRAM_FILE;
export const ofTests = ({ file }: GhcDiagnostic): boolean => file === TESTS || file === TESTS_FILE;

/** Where the code of a module starts from `at` on: after white space, comments and pragmas. */
function codeStart(text: string, at = 0): number {
  for (let end = at; ; ) {
    end += /^\s*/.exec(text.slice(end))?.[0].length ?? 0;
    const line = /^--+(?![!#$%&*+./<=>?@\\^|~:]).*/.exec(text.slice(end));
    if (line) end += line[0].length;
    else if (text.startsWith("{-", end)) {
      let depth = 0;
      do {
        const mark = /\{-|-\}/g;
        mark.lastIndex = end;
        const found = mark.exec(text);
        if (!found) return text.length;
        depth += found[0] === "{-" ? 1 : -1;
        end = mark.lastIndex;
      } while (depth > 0);
    } else return end;
  }
}

/** Where the header `module X (…) where` ends, if one starts at `at`. */
function headerEnd(text: string, at: number): number | undefined {
  if (!/^module\s/.test(text.slice(at))) return undefined;
  for (let end = at; end < text.length; ) {
    end = codeStart(text, end);
    const word = /^(?:[\w'.]+|[^\w])/.exec(text.slice(end))?.[0] ?? "";
    end += word.length;
    if (word === "where") return end;
  }
  return undefined;
}

/**
 * A text as the module `name` that exports all it defines, whatever its own header says, with further
 * imports. GHC counts the lines as those of `file`.
 */
export function asModule(name: string, text: string, file: string, imports = ""): string {
  const start = codeStart(text);
  const from = headerEnd(text, start) ?? start;
  const before = text.slice(0, from).split("\n");
  const indent = (before.at(-1) ?? "").replace(/[^\t]/g, " ");
  return [
    text.slice(0, start),
    `module ${name} where`,
    ...(imports === "" ? [] : [imports]),
    `{-# LINE ${before.length} "${file}" #-}`,
    indent + text.slice(from),
  ].join("\n");
}

/** The files of a check, and the `Main` that runs it; `mark` begins each line of the report. */
export function testFiles(code: string, tests: string, mark: string) {
  return {
    files: {
      [PROGRAM_FILE]: asModule("Program", code, CODE),
      [TESTS_FILE]: asModule("Tests", tests, TESTS, "import Program"),
      [`${DIR}/Test/HUnit.hs`]: HUNIT,
    },
    runner: RUNNER.replace('"MARK"', JSON.stringify(mark)),
  };
}

/** A place in the program, as an exception's text names it: `Main.hs:3:9`, `Main.hs:(3,1)-(4,9)`. */
const PLACE = /\bMain\.hs:\(?(\d+)[:,](\d+)\S*/;

/**
 * An exception's message without the place that it begins with, and the first place in the program that it or
 * its backtrace names.
 */
export function thrown(text: string, backtrace: string): GhcDiagnostic {
  const place = PLACE.exec(text) ?? PLACE.exec(backtrace);
  const message = text.replace(new RegExp(`^${PLACE.source} `), "").trimEnd();
  if (!place) return { severity: "error", message };
  const [line, column] = [Number(place[1]), Number(place[2])];
  const span = { startLine: line, startColumn: column, endLine: line, endColumn: column };
  return { severity: "error", span, message };
}
