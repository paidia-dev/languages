import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///scheme/main.scm";
const PROGRAM = [
  "(import (scheme base) (scheme write))",
  "",
  "(define-syntax swap!",
  "  (syntax-rules ()",
  "    ((_ a b) (let ((tmp a)) (set! a b) (set! b tmp)))))",
  "",
  "(define (fact n) (if (< n 2) 1 (* n (fact (- n 1)))))",
  "(define x 1)",
  "(define y 2)",
  "(swap! x y)",
  '(display "fact 20 = ")',
  "(fact 20)",
  "(list x y)",
  "",
].join("\n");

test.skip(
  !hasPackage("scheme"),
  "the Scheme package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Scheme runs a program, and shows errors", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("scheme"));

  await page.evaluate(({ uri, text }) => window.harness.editor("scheme", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-scheme");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: each top-level value is printed, and what the program writes.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /=> 2432902008176640000/, {
    timeout: 120_000,
  });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    text?: string;
  };
  expect(ran.status).toBe("ok");
  expect(await editor.getAttribute("data-ran")).toContain("fact 20 = ");
  expect(await editor.getAttribute("data-ran")).toContain("=> (2 1)");

  // A malformed form fails in the interpreter's expansion: its message, and no value before it.
  const malformed = await page.evaluate(async () => {
    const uri = "playground:///scheme/malformed.scm";
    window.harness.open("scheme", uri, "(let ((a)) a)\n");
    const { streamed, result } = await window.harness.run("scheme", uri);
    return {
      status: result.status,
      text: JSON.stringify(streamed),
      result: JSON.stringify(result),
    };
  });
  expect(malformed.status).toBe("error");
  expect(malformed.result).toContain("bad let syntax");
  expect(malformed.text).not.toContain("=>");

  // `(exit #f)` ends the run with a failure status: the next form does not run.
  const exited = await page.evaluate(async () => {
    const uri = "playground:///scheme/exit.scm";
    window.harness.open("scheme", uri, '(display "a")\n(exit #f)\n(display "b")\n');
    const { streamed, result } = await window.harness.run("scheme", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(exited.status).toBe("error");
  expect(exited.text).toContain("a");
  expect(exited.text).not.toContain('"b"');

  // Recursion without end is an error, not the end of the worker; the next
  // run is clean even after a program redefined a standard procedure.
  const deep = await page.evaluate(async () => {
    const uri = "playground:///scheme/deep.scm";
    window.harness.open("scheme", uri, "(define (f n) (+ 1 (f n)))\n(set! car cdr)\n(f 1)\n");
    const first = await window.harness.run("scheme", uri);
    window.harness.open("scheme", uri, "(car '(1 2))\n");
    const second = await window.harness.run("scheme", uri);
    return { first: JSON.stringify(first.result), second: JSON.stringify(second.streamed) };
  });
  expect(deep.first).toContain("out of stack space");
  expect(deep.second).toContain("=> 1");

  // An unbound name: a warning under it.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("(display (undefined-name 1))\n");
  await expect(editor.locator(".cm-lintRange-warning").first()).toBeAttached({
    timeout: 120_000,
  });
});
