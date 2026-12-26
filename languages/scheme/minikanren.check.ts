/**
 * Runs faster-miniKanren's own tests on the built package's library `(faster-minikanren)`: that
 * project supports other Schemes, so its tests show that the names given to it here
 * (libraries/faster-minikanren/r6rs.scm) mean the same. Its slowest file, of quines, is left out,
 * as an example has one; the others have 361. Run by the `scheme-minikanren` check, under Node.js in the world the
 * sandbox frame gives a worker:
 *
 *   node languages/scheme/minikanren.check.ts <package-dir> <faster-minikanren's source>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, source] = process.argv.slice(2);
if (!dir || !source) throw new Error("usage: minikanren.check.ts <package-dir> <source>");

/** The project's `test` macro and its `printf`, with the failures counted. */
const HARNESS = `
(import (scheme base) (scheme write) (faster-minikanren) (faster-minikanren numbers))
(define passed 0)
(define failed 0)
(define (printf . arguments) #f)
(define-syntax test
  (syntax-rules ()
    ((_ title expression expected)
     (let ((computed expression) (wanted expected))
       (cond ((equal? computed wanted) (set! passed (+ passed 1)))
             (else (set! failed (+ failed 1))
                   (write (list title 'wanted wanted 'computed computed))
                   (newline)))))))
`;

const FILES = [
  "==-tests",
  "symbolo-tests",
  "numbero-tests",
  "symbolo-numbero-tests",
  "stringo-tests",
  "disequality-tests",
  "absento-closure-tests",
  "absento-tests",
  "test-infer",
  "simple-interp",
  "test-simple-interp",
  "test-numbers",
];
const texts = await Promise.all(FILES.map((f) => readFile(join(source, `${f}.scm`), "utf8")));
const program = [
  HARNESS,
  // Chibi reads brackets as symbols, as in the library (modules/languages/_scheme/chibi.nix).
  ...texts.map((t) => t.replaceAll("[", "(").replaceAll("]", ")")),
  "(write (list 'failed failed 'passed passed))",
].join("\n");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });
const uri = pkg.open(program, { uri: "playground:///check/tests.scm" });
const result = await pkg.produce(
  { output: "run", textDocument: { uri }, trigger: "run" },
  { timeoutMs: 300_000 },
);
await pkg.close();
const printed = result.items.map((i) => (i.data as { text?: string }).text ?? "").join("");
console.log(printed.slice(-4000));
if (result.status !== "ok" || !/\(failed 0 passed 361\)\n?$/.test(printed)) process.exit(1);
