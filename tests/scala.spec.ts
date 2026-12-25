import { expect, openHarness, test } from "./fixture.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///scala/Main.scala";
const PROGRAM = [
  "enum Color:",
  "  case Red, Green",
  "",
  "@main def hello(): Unit =",
  '  println("Hello from Scala " + Color.values.mkString(", "))',
  "",
].join("\n");

test.skip(
  !hasPackage("scala"),
  "the Scala package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Scala runs a program, and shows a type error", async ({ page, browserName }) => {
  // WebKit has every feature the module needs, but runs it some thirty times slower: the start
  // takes minutes and a compile more than five (docs/plan.md L30).
  test.skip(browserName === "webkit", "the compiler's module is too slow in WebKit (L30)");
  test.setTimeout(300_000);
  await openHarness(page);
  const download = await page.evaluate(() => window.harness.load("scala"));
  expect(download).toMatchObject({ runtime: "wasm+wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("scala", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-scala");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked by Scala.js, imported from a blob: URL, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Scala Red, Green/, {
    timeout: 180_000,
  });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An uncaught exception: status error, with the exception's text.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///scala/Boom.scala";
    window.harness.open(
      "scala",
      uri,
      '@main def boom(): Unit =\n  throw IllegalStateException("boom")\n',
    );
    const { result } = await window.harness.run("scala", uri);
    return { status: result.status, text: JSON.stringify(result) };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("IllegalStateException");

  // A type error: the compiler's diagnostic under the text, as the reader types.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('def bad: Int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  await expectLongPrint(
    page,
    "scala",
    "playground:///scala/Long.scala",
    `@main def long(): Unit =\n  println("x" * ${LONG})\n`,
  );
});
