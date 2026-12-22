import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///php/main.php";
const PROGRAM = [
  "<p>Total</p>",
  "<?php",
  "$words = ['Ada', 'Grace'];",
  "echo str_repeat('=', 5), PHP_EOL;",
  "foreach ($words as $word) {",
  '    printf("%s is %d long\\n", $word, strlen($word));',
  "}",
  "",
].join("\n");

test.skip(!hasPackage("php"), "the PHP package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("PHP runs a program with HTML and input, answers hover and completion, and shows errors", async ({
  page,
}) => {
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
  await page.evaluate(() => window.harness.load("php"));

  await page.evaluate(({ uri, text }) => window.harness.editor("php", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-php");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: the HTML outside the tags is text, before what the program prints.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  // The output arrives in chunks of the run's choosing: compare the text, not the chunks.
  const ran = (): Promise<{ status?: string; text: string }> =>
    editor.getAttribute("data-ran").then((attribute) => {
      const parsed = JSON.parse(attribute ?? "{}") as {
        status?: string;
        streamed?: { data: { text: string } }[];
      };
      return {
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        text: (parsed.streamed ?? []).map((i) => i.data.text).join(""),
      };
    });
  await expect
    .poll(async () => (await ran()).text, { timeout: 60_000 })
    .toBe("<p>Total</p>\n=====\nAda is 3 long\nGrace is 5 long\n");
  expect((await ran()).status).toBe("ok");

  // An uncaught exception: what was printed before it, PHP's message, a diagnostic at its line.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///php/boom.php";
    window.harness.open("php", uri, "<?php\necho 'before';\nthrow new LogicException('no');\n");
    const { streamed, result } = await window.harness.run("php", uri);
    return {
      status: result.status,
      text: JSON.stringify(streamed),
      result: JSON.stringify(result.items),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.text).toContain("Uncaught LogicException: no in /app/main.php:3");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // The browser's stack runs out in PHP's C code: each browser has its own error for it, and the
  // reader one message.
  const deep = await page.evaluate(async () => {
    const uri = "playground:///php/deep.php";
    window.harness.open("php", uri, "<?php function f() { array_map('f', [1]); } echo 'a'; f();");
    const { streamed, result } = await window.harness.run("php", uri);
    return { status: result.status, text: JSON.stringify([...streamed, ...(result.items ?? [])]) };
  });
  expect(deep.status).toBe("error");
  expect(deep.text).toContain("nested too deep for the browser's stack");

  // A database lives in the run's memory, and each run starts fresh.
  const fresh = await page.evaluate(async () => {
    const uri = "playground:///php/fresh.php";
    window.harness.open(
      "php",
      uri,
      "<?php $db = new PDO('sqlite:left.db'); echo count($db->query('SELECT * FROM sqlite_schema')->fetchAll()); $db->exec('CREATE TABLE t (x)');",
    );
    await window.harness.run("php", uri);
    const { streamed } = await window.harness.run("php", uri);
    return streamed.map((i) => (i.data as { text: string }).text).join("");
  });
  expect(fresh).toBe("0");

  await expectLongPrint(
    page,
    "php",
    "playground:///php/long.php",
    `<?php echo str_repeat("x", ${LONG}), "\\n";\n`,
  );

  // Hover: the declaration of `str_repeat`, from PHP's own stubs.
  const hover = await page.evaluate((uri) => window.harness.hover("php", uri, 3, 7), URI);
  expect(JSON.stringify(hover)).toContain("str_repeat(string $string, int $times): string");

  // Completion: PHP's functions.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("array_fl");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("array_flip", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText("ip($words);\n$x = = 1;\n");

  // A syntax error: PHP's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
