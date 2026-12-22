import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///logo/main.logo";
const PROGRAM = [
  "; A square",
  "to square :side",
  "  repeat 4 [forward :side right 90]",
  "end",
  "square 100",
  "print pos",
  "",
].join("\n");

test.skip(
  !hasPackage("logo"),
  "the Logo package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Logo draws, fills, reads input, stops an endless program and shows an error", async ({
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
  await page.evaluate(() => window.harness.load("logo"));

  await page.evaluate(({ uri, text }) => window.harness.editor("logo", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-logo");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-comment").first()).toBeAttached();

  /** What a program left: its status, its text and its drawing. */
  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("logo", uri, text);
        const { streamed, result } = await window.harness.run("logo", uri);
        const items = [...streamed, ...(result.items ?? [])];
        return {
          status: result.status,
          text: items
            .filter((i) => i.kind === "text/x-ansi")
            .map((i) => (i.data as { text: string }).text)
            .join(""),
          drawings: items.filter((i) => i.kind === "image/svg+xml").map((i) => i.data as string),
          kinds: items.map((i) => i.kind),
        };
      },
      { uri: `playground:///logo/${name}.logo`, text },
    );

  const ran = await run("ran", PROGRAM);
  expect(ran.status).toBe("ok");
  expect(ran.text).toBe("0 0\n");
  expect(ran.drawings).toHaveLength(1);
  expect(ran.drawings[0]).toContain(
    'stroke="#000000" stroke-width="1" d="M300 300L300 200L400 200',
  );

  // FILL needs the canvas's pixels, so the drawing is a picture of them.
  const filled = await run(
    "filled",
    `${PROGRAM}penup setpos [50 50] setpencolor "tomato fill hideturtle\n`,
  );
  expect(filled.status).toBe("ok");
  const pixels = await page.evaluate(async (svg) => {
    const png = /href="(data:image\/png;base64,[^"]*)"/.exec(svg)?.[1] ?? "";
    const binary = atob(png.slice(png.indexOf(",") + 1));
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))], { type: "image/png" }),
    );
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    context?.drawImage(image, 0, 0);
    const at = (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
    return { inside: at(310, 290), corner: at(398, 202), outside: at(290, 290) };
  }, filled.drawings[0] ?? "");
  expect(pixels).toEqual({
    inside: [255, 99, 71, 255],
    corner: [255, 99, 71, 255],
    outside: [255, 255, 255, 255],
  });

  // An endless recursion ends before the worker's memory does, with its place and its drawing.
  const deep = await run("deep", "to walk\n  forward 1 right 1 walk\nend\nwalk\n");
  expect(deep.status).toBe("error");
  expect(deep.text).toMatch(/^main\.logo:2:21: Too many calls inside each other\n {2}in walk, /);
  expect(deep.drawings).toHaveLength(1);
  expect(deep.kinds).toContain("application/vnd.playground.diagnostics+json");

  await expectLongPrint(
    page,
    "logo",
    "playground:///logo/long.logo",
    `make "x "${"x".repeat(64)}\nrepeat 14 [make "x word :x :x]\nrepeat ${LONG / 2 ** 20} [type :x]\n`,
  );

  // Hover: jslogo's own guide.
  const hover = await page.evaluate((uri) => window.harness.hover("logo", uri, 2, 14), URI);
  expect(JSON.stringify(hover)).toContain("Move turtle forward");

  // Completion: a procedure of the program.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("squ");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("to square :side", {
    timeout: 30_000,
  });
  // CodeMirror takes no key for a popup younger than 75 ms.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-content")).toContainText("square");

  // An error as you type: a name that nothing defines.
  await page.keyboard.insertText(" 5\nforwrd 10\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
