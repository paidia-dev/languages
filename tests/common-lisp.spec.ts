import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///common-lisp/main.lisp";
const PROGRAM = [
  ";; Squares.",
  "(defun square (n)",
  '  "The square of a number."',
  "  (* n n))",
  '(format t "~{~a~^, ~}~%" (mapcar #\'square (list 1 2 3)))',
  "(expt 2 100)",
  "",
].join("\n");

test.skip(
  !hasPackage("common-lisp"),
  "the Common Lisp package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Common Lisp runs a program, completes and shows an error", async ({ page }) => {
  test.setTimeout(180_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("common-lisp"));

  await page.evaluate(({ uri, text }) => window.harness.editor("common-lisp", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-common-lisp");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  const run = (name: string, text: string, output?: string, line = 0) =>
    page.evaluate(
      async ({ uri, text, output, at }) => {
        window.harness.open("common-lisp", uri, text);
        const { streamed, result } = await (output
          ? window.harness.run("common-lisp", uri, output, at)
          : window.harness.run("common-lisp", uri));
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
          values: items.filter((i) => i.kind === "text/plain").map((i) => i.data as string),
          code: items
            .filter((i) => i.kind.endsWith("code+json"))
            .map((i) => (i.data as { text: string }).text),
        };
      },
      {
        uri: `playground:///common-lisp/${name}.lisp`,
        text,
        output,
        at: { line, character: 1 },
      },
    );

  // What it prints, then the values that say something.
  expect(await run("ran", PROGRAM)).toEqual({
    status: "ok",
    text: "1, 4, 9\n",
    values: ["=> 1267650600228229401496703205376\n"],
    code: [],
  });

  // An error with its place and calls; calls deeper than one of the browser's stacks holds.
  const boom = await run("boom", "(defun f (x) (list (/ 1 x)))\n(print 1)\n(f 0)\n");
  expect(boom.status).toBe("error");
  expect(boom.text).toMatch(
    /1 main\.lisp:3: DIVISION-BY-ZERO in \(\/ 1 0\)\n {2}in F \(main\.lisp:1\)/,
  );
  const deep = await run(
    "deep",
    "(defun depth (n) (if (zerop n) 0 (1+ (depth (1- n)))))\n(print (depth 9500))\n(depth 1000000)\n",
  );
  expect(deep.text).toMatch(
    /9500 main\.lisp:3: The calls are nested too deeply: the stack holds no more than \d{5} here, the last of DEPTH/,
  );

  // The macro at the cursor, written out, and a function's bytecode.
  const square = "(defmacro twice (form) `(progn ,form ,form))\n(twice (print 1))\n";
  expect((await run("expanded", square, "expand", 1)).code).toEqual([
    "(progn (print 1) (print 1))",
  ]);
  expect((await run("bytecode", "(defun one () 1)\n", "bytecode")).code[0]).toMatch(/QUOTE\s+1/);

  await expectLongPrint(
    page,
    "common-lisp",
    "playground:///common-lisp/long.lisp",
    `(write-string (make-string ${LONG} :initial-element #\\x))\n`,
  );

  // Hover: the document's own function, and ECL's documentation.
  const hover = (line: number, character: number) =>
    page
      .evaluate(
        ({ uri, line, character }) => window.harness.hover("common-lisp", uri, line, character),
        { uri: URI, line, character },
      )
      .then((h) => JSON.stringify(h));
  expect(await hover(4, 37)).toContain("The square of a number.");
  expect(await hover(4, 28)).toContain("mapcar");

  // Completion, and a mark at a call with too many arguments.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("(string-upc");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("string-upcase", {
    timeout: 30_000,
  });
  // CodeMirror takes no key for a popup younger than 75 ms.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-content")).toContainText("(string-upcase");
  await page.keyboard.insertText(' "a")\n(square 1 2)\n');
  await expect(editor.locator(".cm-lintRange").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("a Common Lisp program without a text for its input asks for a line", async ({ page }) => {
  test.setTimeout(120_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() =>
    window.harness.playground("common-lisp", "asks", {
      code: '(princ "Name? ")\n(format t "~~~a~~~%" (read-line))\n',
    }),
  );
  const asks = page.locator("#asks");
  await asks.locator(".pg-run").click();
  await asks.locator(".pg-ask-line").fill("Ada", { timeout: 60_000 });
  await asks.locator(".pg-ask-line").press("Enter");
  await expect(asks).toContainText("~Ada~", { timeout: 30_000 });
});

test("a Common Lisp program that never ends holds neither the playground beside it nor the next run", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(async () => {
    await window.harness.playground("common-lisp", "endless", {
      // It prints "forty": the text of the program is in the playground too.
      code: '(defvar *x* 1)\n(format t "~r~%" 40)\n(loop)\n',
    });
    await window.harness.playground("common-lisp", "beside", {
      code: "(list :bound (boundp '*x*))\n",
    });
  });
  const endless = page.locator("#endless");
  const beside = page.locator("#beside");
  await endless.locator(".pg-run").click();
  await expect(endless).toContainText("forty", { timeout: 60_000 });
  await beside.locator(".pg-run").click();
  await expect(beside).toContainText("=> (:BOUND NIL)", { timeout: 30_000 });

  await endless.locator(".pg-stop").click();
  await expect(endless.locator(".pg-run")).toBeEnabled();
  // The one that was stopped runs again, and so does the other.
  await beside.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("(+ 40 2)");
  await beside.locator(".pg-run").click();
  await expect(beside).toContainText("=> 42", { timeout: 30_000 });
  await endless.locator(".pg-run").click();
  await expect(endless.locator(".pg-stop")).toBeEnabled();
  // Not what the stopped run printed.
  await expect(endless).not.toContainText("earlier run", { timeout: 60_000 });
  await expect(endless).toContainText("forty");
  await endless.locator(".pg-stop").click();
  await expect(endless.locator(".pg-run")).toBeEnabled();
});
