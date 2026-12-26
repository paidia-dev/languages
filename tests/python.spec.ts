import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expect, openHarness, test } from "./fixture.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
import { testNotebook } from "./notebook.ts";
import { FULL, hasPackage } from "./sites.ts";

const URI = "playground:///python/main.py";
const PROGRAM = [
  "import asyncio",
  "",
  "async def main() -> None:",
  "    await asyncio.sleep(0.01)",
  '    greeting: str = "Hello from Python"',
  "    print(greeting)",
  "",
  "asyncio.run(main())",
  "",
].join("\n");

test.skip(
  !hasPackage("python"),
  "the Python package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Python runs a program, answers hover, and shows a type error", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("python"));

  await page.evaluate(({ uri, text }) => window.harness.editor("python", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-python");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();
  // ty's semantic tokens: the module is a namespace, which the grammar cannot tell.
  await expect(editor.locator(".pg-t-type").first()).toHaveText("asyncio", { timeout: 30_000 });

  // Run: Pyodide executes it (a top-level asyncio.run included) and it prints.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Python/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An exception: status error, its traceback, and a diagnostic at its line.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///python/boom.py";
    window.harness.open("python", uri, 'print("before")\nraise ValueError("boom")\n');
    const { streamed, result } = await window.harness.run("python", uri);
    return {
      status: result.status,
      text: JSON.stringify(streamed),
      result: JSON.stringify(result),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.text).toContain("ValueError: boom");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // The time zones come when a program imports `zoneinfo`. One that nests too deeply for the browser's
  // stack ends with a sentence, whatever the browser calls that error, and Python goes on.
  const said = await page.evaluate(async () => {
    const run = async (name: string, text: string) => {
      const uri = `playground:///python/${name}.py`;
      window.harness.open("python", uri, text);
      return window.harness
        .run("python", uri)
        .then(({ streamed }) => JSON.stringify(streamed), String);
    };
    const zone = 'from zoneinfo import ZoneInfo\nprint(ZoneInfo("Asia/Tokyo"))\n';
    const deep = "x = []\nfor _ in range(100_000): x = [x]\nrepr(x)\n";
    return [await run("zone", zone), await run("deep", deep), await run("anew", zone)];
  });
  expect(said[0]).toContain("Asia/Tokyo");
  expect(said[1]).toContain("RecursionError: the program's calls or values are nested deeper");
  expect(said[1]).not.toContain("wasm");
  expect(said[2]).toContain("Asia/Tokyo");

  // Hover: ty's answer for `print`.
  const hover = await page.evaluate((uri) => window.harness.hover("python", uri, 5, 6), URI);
  expect(JSON.stringify(hover)).toContain("print");

  // A type error: ty's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('n: int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  // A completion that needs an import brings it (D187): ty's edit, placed at the top.
  await page.keyboard.insertText("defaultd");
  await page.keyboard.press("Control+Space");
  // A click: CodeMirror takes no Enter in the first moment after the list opens.
  await page
    .locator(".cm-tooltip-autocomplete li[aria-selected]")
    .filter({ hasText: "defaultdict" })
    .click({ timeout: 60_000 });
  await expect(editor.locator(".cm-content")).toContainText("from collections import defaultdict");

  await expectLongPrint(page, "python", "playground:///python/long.py", `print("x" * ${LONG})\n`);

  await expectVerdicts(page, "python", "playground:///python/check.py", {
    code: 'print("ok forged")\n\ndef total(xs):\n    return xs[0]\n',
    tests:
      "def test_one():\n    assert total([1]) == 1\n\ndef test_two():\n    assert total([1, 2]) == 3\n",
    verdicts: ["ok test_one", "FAIL test_two: expected 3, got 1"],
  });
});

testNotebook("python", "Python");

test("Python with packages imports numpy, shows a figure, and ty knows them", async ({ page }) => {
  test.skip(!hasPackage("python-packages"), "no python-packages in the e2e directory");
  test.setTimeout(300_000);

  // The page's playground: a run installs numpy and matplotlib from the package, and the
  // figure is an image in the output.
  await openPage(page, `${FULL}/python-packages.html`);
  const plot = page.locator("#plot");
  // Before the first download the button also names its size ("Run: downloads …").
  await plot.getByRole("button", { name: /^Run(:|$)/ }).click();
  await expect(plot).toContainText("points: 50", { timeout: 180_000 });
  const image = plot.locator("img.pg-item-svg");
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // ty resolves numpy: the import is no error, and an array is not an int.
  await openHarness(page);
  await page.evaluate(() => window.harness.load("python-packages"));
  await page.evaluate(({ uri, text }) => window.harness.editor("python-packages", uri, text), {
    uri: "playground:///python-packages/main.py",
    text: "import numpy as np\nn: int = np.zeros(3)\n",
  });
  const errors = page.locator("#editor-python-packages .cm-lintRange-error");
  await expect(errors.first()).toBeAttached({ timeout: 120_000 });
  // The colouring splits the mark, if it is there first.
  await expect.poll(async () => (await errors.allTextContents()).join("")).toBe("np.zeros(3)");
});
