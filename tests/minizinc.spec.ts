import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///minizinc/main.mzn";
const MODEL = [
  "% Which things go into the bag?",
  "enum Item = { Tent, Stove, Lamp };",
  "array[Item] of int: weight = [28, 14, 5];",
  "array[Item] of int: value = [60, 35, 12];",
  "int: capacity = 40;",
  "array[Item] of var bool: packed;",
  "constraint sum(i in Item)(weight[i] * packed[i]) <= capacity;",
  "var int: worth = sum(i in Item)(value[i] * packed[i]);",
  "solve maximize worth;",
  "",
].join("\n");

/** More pigeons than holes, without the constraint that would see it at once. */
const PIGEONS = `array[1..13] of var 1..12: hole;
constraint forall(i, j in 1..13 where i < j)(hole[i] != hole[j]);
`;

test.skip(
  !hasPackage("minizinc"),
  "the minizinc package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("MiniZinc optimizes, stops an endless search, and shows a type error", async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("minizinc"));

  await page.evaluate(({ uri, text }) => window.harness.editor("minizinc", uri, text), {
    uri: URI,
    text: MODEL,
  });
  const editor = page.locator("#editor-minizinc");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  // Run: the text of the command.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /==========/, { timeout: 90_000 });

  // An endless search ends with its worker when the document runs again.
  const stopped = await page.evaluate(async (pigeons) => {
    const uri = "playground:///minizinc/endless.mzn";
    window.harness.open("minizinc", uri, pigeons);
    const first = window.harness.run("minizinc", uri);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const began = performance.now();
    window.harness.open("minizinc", uri, "var 7..7: done;\n");
    const { streamed } = await window.harness.run("minizinc", uri);
    await first.catch(() => {});
    return {
      text: streamed.map((i) => (i.data as { text?: string }).text ?? "").join(""),
      ms: performance.now() - began,
    };
  }, PIGEONS);
  expect(stopped.text).toBe("done = 7;\n----------\n");
  expect(stopped.ms).toBeLessThan(30_000);

  // A type error: MiniZinc's own, at its place, without a run.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type('constraint capacity = "forty";\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeVisible({ timeout: 30_000 });
});
