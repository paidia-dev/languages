import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///egglog/main.egg";
const PROGRAM = [
  "; Addition commutes.",
  "(datatype Math (Num i64) (Add Math Math))",
  "(rewrite (Add a b) (Add b a))",
  "(let $sum (Add (Num 1) (Num 2)))",
  "(run 2)",
  "(extract $sum 2)",
  "(check (= $sum (Add (Num 2) (Num 1))))",
  "",
].join("\n");

test.skip(
  !hasPackage("egglog"),
  "the egglog package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("egglog runs a program, and shows an error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("egglog"));

  await page.evaluate(({ uri, text }) => window.harness.editor("egglog", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-egglog");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("egglog", uri, text);
        const { streamed, result } = await window.harness.run("egglog", uri);
        const items = [...streamed, ...(result.items ?? [])];
        const data = (kind: string) =>
          items.filter((i) => i.kind.includes(kind)).map((i) => i.data);
        return {
          status: result.status,
          text: (data("x-ansi") as { text: string }[]).map((d) => d.text).join(""),
          verdicts: data("verdicts").flat(),
        };
      },
      { uri: `playground:///egglog/${name}.egg`, text },
    );

  const ran = await run("ran", PROGRAM);
  expect(ran.status).toBe("ok");
  expect(ran.text).toBe("(\n   (Add (Num 1) (Num 2))\n   (Add (Num 2) (Num 1))\n)\n");
  expect(ran.verdicts).toEqual([{ name: "(check (= $sum (Add (Num 2) (Num 1))))", ok: true }]);

  // A term nested deeper than any program's: the browser's stack holds it, or the run says so.
  const deep = `(datatype N (Z) (S N))\n(extract ${"(S ".repeat(500)}(Z)${")".repeat(500)})\n`;
  expect((await run("deep", deep)).text.length).toBe(500 * 4 + 4);

  // An error as you type, from egglog's type checker.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("(Nun 1)\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
