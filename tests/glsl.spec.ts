import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///glsl/main.glsl";
/** Red to the right, green to the top, blue by the time. */
const PROGRAM = [
  "void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
  "  vec2 p = step(0.5, fragCoord / iResolution.xy);",
  "  fragColor = vec4(p, iTime, 1.0);",
  "}",
  "",
].join("\n");
const NO_WEBGL = "This browser gives a program no WebGL here";

test.skip(
  !hasPackage("glsl"),
  "the GLSL package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

// Without a graphics card Chromium draws in software once it is told to use one. The other two have no WebGL then.
test.use({
  launchOptions: async ({ browserName }, use) =>
    use(browserName === "chromium" ? { args: ["--enable-gpu"] } : {}),
});

test("GLSL draws a shader, says when it cannot, and shows an error", async ({
  page,
  browserName,
}) => {
  await openHarness(page);
  await page.evaluate(() => window.harness.load("glsl"));
  await page.evaluate(({ uri, text }) => window.harness.editor("glsl", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-glsl");
  await expect(editor.locator(".pg-t-type, .pg-t-storage, .pg-t-keyword").first()).toBeAttached();

  /** What a run leaves: its status, its words, and the colours of the picture's corners. */
  const run = () =>
    page.evaluate(async (uri) => {
      const { streamed, result } = await window.harness.run("glsl", uri);
      const items = [...streamed, ...(result.items ?? [])];
      const png = items.find(({ kind }) => kind === "image/png")?.data as
        | { base64: string }
        | undefined;
      const corners: Record<string, number[]> = {};
      if (png !== undefined) {
        const bytes = Uint8Array.from(atob(png.base64), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
        corners["top left"] = at(1, 1);
        corners["bottom right"] = at(canvas.width - 2, canvas.height - 2);
      }
      return {
        status: result.status,
        words: JSON.stringify(items.map(({ data }) => data)),
        corners,
      };
    }, URI);

  const drawn = await run();
  if (browserName === "chromium") {
    expect(drawn.status).toBe("ok");
    expect(drawn.corners).toEqual({
      "top left": [0, 255, 0, 255],
      "bottom right": [255, 0, 0, 255],
    });

    // The browser takes the card away, as it does after a picture that takes too long.
    for (const worker of page.workers())
      await worker.evaluate(() => {
        const draw = WebGL2RenderingContext.prototype.drawArrays;
        WebGL2RenderingContext.prototype.drawArrays = function (...how) {
          this.getExtension("WEBGL_lose_context")?.loseContext();
          draw.apply(this, how);
        };
      });
    const lost = await run();
    expect(lost.status).toBe("error");
    expect(lost.words).toContain("The browser took the graphics card away");
  } else {
    expect(drawn.status).toBe("error");
    expect(drawn.words).toContain(NO_WEBGL);
  }

  // An error as you type, from glslang.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("float a = 1;\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
