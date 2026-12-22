import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///uiua/main.ua";
const PROGRAM = ["# Two rows of three", "↯2_3⇡6", '&p "printed"', ""].join("\n");

test.skip(
  !hasPackage("uiua"),
  "the Uiua package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Uiua runs a program, draws a picture, completes names to glyphs and shows an error", async ({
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
  await page.evaluate(() => window.harness.load("uiua"));

  await page.evaluate(({ uri, text }) => window.harness.editor("uiua", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-uiua");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  /** What a program left: its status, its text and its pictures. */
  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("uiua", uri, text);
        const { streamed, result } = await window.harness.run("uiua", uri);
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
          values: items.filter((i) => i.kind === "text/plain").map((i) => i.data as string),
          pictures: items.filter((i) => i.kind === "image/svg+xml").map((i) => i.data as string),
          kinds: items.map((i) => i.kind),
        };
      },
      { uri: `playground:///uiua/${name}.ua`, text },
    );

  // What it prints comes first, then the stack, arrays drawn.
  const ran = await run("ran", PROGRAM);
  expect(ran.status).toBe("ok");
  expect(ran.text).toBe("printed\n");
  expect(ran.values).toHaveLength(1);
  expect(ran.values[0]).toMatch(/^╭─\s+\n╷ 0 1 2\s+\n\s+3 4 5\s+\n\s+╯\n$/);

  // An array of 40 by 40 numbers from 0 to 1 is a picture, which the browser draws: black at its
  // top left corner, white at its bottom right.
  const drawn = await run("picture", "÷1599↯40_40⇡1600\n");
  expect(drawn.pictures).toHaveLength(1);
  const corners = await page.evaluate(async (svg) => {
    const image = new Image();
    image.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context?.drawImage(image, 0, 0);
    const at = (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
    return [at(1, 1), at(canvas.width - 2, canvas.height - 2)];
  }, drawn.pictures[0] ?? "");
  expect(corners).toEqual([
    [0, 0, 0, 255],
    [255, 255, 255, 255],
  ]);

  // A function that calls itself without end meets Uiua's limit, not the browser's stack: the
  // worker lives, and the next run is fresh.
  const deep = await run("deep", "F ← |1 ⨬(F+1|1)=¯1.\nF 0\n");
  expect(deep.status).toBe("error");
  expect(deep.text).toContain("Recursion limit reached");
  const again = await run("again", "F 0\n");
  expect(again.text).toContain("Unknown identifier `F`");
  expect(again.kinds).toContain("application/vnd.playground.diagnostics+json");

  await expectLongPrint(page, "uiua", "playground:///uiua/long.ua", `&p ↯${LONG}@x\n`);

  // Hover: Uiua's documentation of a glyph.
  const hover = await page.evaluate((uri) => window.harness.hover("uiua", uri, 1, 0), URI);
  expect(JSON.stringify(hover)).toContain("↯ reshape");

  // Completion: a glyph for its name.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("revers");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("reverse ⇌", {
    timeout: 30_000,
  });
  // CodeMirror takes no key for a popup younger than 75 ms.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-content")).toContainText("⇌");

  // An error as you type, from Uiua's compiler.
  await page.keyboard.insertText(" nothing\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
