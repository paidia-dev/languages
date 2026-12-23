import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///typescript/main.ts";
const PROGRAM = [
  "const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));",
  "await sleep(5);",
  'const greeting: string = "Hello from TypeScript";',
  "console.log(greeting);",
  "",
].join("\n");

test.skip(
  !hasPackage("typescript"),
  "the TypeScript package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("TypeScript runs a program, answers hover, and checks strictly without the DOM", async ({
  page,
}) => {
  test.setTimeout(120_000);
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
  await page.evaluate(() => window.harness.load("typescript"));

  await page.evaluate(({ uri, text }) => window.harness.editor("typescript", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-typescript");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: transpiled, imported from a blob: URL, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from TypeScript/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // What it printed before a wait is shown before it goes on. An uncaught exception: status
  // error, and its message.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///typescript/boom.ts";
    const wait = "await new Promise((done) => setTimeout(done, 50));";
    const text = `console.log("before");\n${wait}\nconsole.log("after");\nthrow new Error("boom");\n`;
    window.harness.open("typescript", uri, text);
    const { streamed, result } = await window.harness.run("typescript", uri);
    return {
      status: result.status,
      printed: streamed.map((item) => (item.data as { text: string }).text),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.printed.slice(0, 2)).toEqual(["before\n", "after\n"]);
  expect(boom.printed.join("")).toContain("Uncaught Error: boom");

  // A worker the program starts: typed by the environment, its console in the output.
  const worker = await page.evaluate(async () => {
    const uri = "playground:///typescript/worker.ts";
    const text = [
      "const source: string = 'onmessage = (e) => { console.log(\"got\", e.data); close(); };';",
      "const worker: Worker = new Worker(URL.createObjectURL(new Blob([source])));",
      "worker.postMessage(7);",
      "",
    ].join("\n");
    window.harness.open("typescript", uri, text);
    const { streamed, result } = await window.harness.run("typescript", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(worker.status).toBe("ok");
  expect(worker.text).toContain("got 7");

  // The `js` output: the program without its types.
  const js = await page.evaluate(async (uri) => {
    const { result } = await window.harness.run("typescript", uri, "js");
    return JSON.stringify(result);
  }, URI);
  expect(js).toContain("const greeting = ");
  expect(js).not.toContain(": string");

  // Hover: the language service's answer for `console`.
  const hover = await page.evaluate((uri) => window.harness.hover("typescript", uri, 3, 2), URI);
  expect(JSON.stringify(hover)).toContain("console");

  // Checked strictly and without the DOM: two errors under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("function f(x) { return document; }\n");
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(2, { timeout: 60_000 });

  await expectLongPrint(
    page,
    "typescript",
    "playground:///typescript/long.ts",
    `console.log("x".repeat(${LONG}));\n`,
  );

  await expectVerdicts(page, "typescript", "playground:///typescript/check.ts", {
    code: [
      "const total = (xs?: number[]): number => {",
      '  if (!xs) throw new RangeError("no numbers");',
      "  return xs[0] ?? 0;",
      "};",
      "",
    ].join("\n"),
    tests: [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("one", () => assert.equal(total([1]), 1));',
      'test("two", () => assert.equal(total([1, 2]), 3));',
      'test("none", () => { total(); });',
      "",
    ].join("\n"),
    verdicts: ["ok one", "FAIL two: expected 3, got 1", "FAIL none: RangeError: no numbers"],
  });

  expect(violations, violations.join("\n")).toEqual([]);
});

test("TypeScript's own server: inlay hints by default, signature help", async ({ page }) => {
  test.setTimeout(120_000);
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("typescript"));
  await page.evaluate(({ uri, text }) => window.harness.editor("typescript", uri, text), {
    uri: "playground:///typescript/hints.ts",
    text: [
      "const xs = [1, 2];",
      "function add(a: number, b: number) { return a + b; }",
      "add(1, 2);",
      "",
    ].join("\n"),
  });
  const hints = page.locator("#editor-typescript .pg-inlay-hint");
  // A variable's inferred type, a return type, and the parameters' names at literals.
  await expect(hints).toHaveText([": number[]", ": number", "a:", "b:"], { timeout: 60_000 });

  // The language worker is TypeScript 7's own server (variant 0, JSPI), not the API's fallback.
  const state = await page.evaluate(() => window.harness.state("typescript"));
  expect(state).toMatchObject({ kind: "ready", variant: 0 });

  // Signature help, which only the server offers (TypeScript 6's package had none either), by
  // its key inside a call.
  const editor = page.locator("#editor-typescript");
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("add(1, ");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+Shift+Space");
    await expect(editor.locator(".cm-lsp-signature-tooltip")).toContainText(
      "add(a: number, b: number): number",
      { timeout: 2000 },
    );
  }).toPass({ timeout: 30_000 });
});
