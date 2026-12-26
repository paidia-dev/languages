import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///bqn/main.bqn";
const PROGRAM = ["# Two rows of three", '•Out "printed"', "2‿3⥊↕6", ""].join("\n");

test.skip(!hasPackage("bqn"), "the BQN package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("BQN runs a program, and shows an error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("bqn"));

  await page.evaluate(({ uri, text }) => window.harness.editor("bqn", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-bqn");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  /** What a program left: its status, its text and its pictures. */
  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("bqn", uri, text);
        const { streamed, result } = await window.harness.run("bqn", uri);
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
          values: items.filter((i) => i.kind === "text/plain").map((i) => i.data as string),
          kinds: items.map((i) => i.kind),
        };
      },
      { uri: `playground:///bqn/${name}.bqn`, text },
    );

  // What it prints comes first, then the last line's value.
  const ran = await run("ran", PROGRAM);
  expect(ran.status).toBe("ok");
  expect(ran.text).toBe("printed\n");
  expect(ran.values).toEqual(["┌─\n╵ 0 1 2\n  3 4 5\n        ┘\n"]);

  // A function that calls itself without end meets CBQN's limit, and the program can catch that.
  // Through a modifier it can meet the browser's own stack first; the report is the same.
  const deep = await run("deep", "F ← {1+𝕊 𝕩}\n•Show F⎊{𝕊 𝕩: •CurrentError@} 0\nF 0\n");
  expect(deep.status).toBe("error");
  expect(deep.text).toMatch(/^"Stack overflow"\nError: Stack overflow\nmain\.bqn:1:/);
  expect(deep.kinds).toContain("application/vnd.playground.diagnostics+json");
  const each = await run("each", "F ← {1+0⊑𝕊¨⋈𝕩}\nF 0\n");
  expect(each.status).toBe("error");
  expect(each.text).toMatch(/^Error: Stack overflow\nmain\.bqn:1:/);

  // An error as you type, from CBQN's compiler.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("nothing\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
