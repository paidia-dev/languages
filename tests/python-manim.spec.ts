/**
 * Python with Manim in a page whose build lets it draw (docs/plan.md L171): the film of a scene, its controls, and what
 * stands there without WebGPU. The page has a directory of its own (tests/prepare.ts), so a server too.
 *
 * Chromium has WebGPU in software (SwiftShader), and the canvas with it. The compute shaders of ManimGX's player are too
 * much for it: one takes longer than eight minutes. The test puts empty ones in their place, so a picture stays without
 * its shapes. What tells pictures apart is what the player sends to the graphics device for each.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { openPage, startTestServer } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { PORTS } from "./sites.ts";

const dir = join(process.env["E2E_DIR"] ?? ".cache/e2e", "films");

test.skip(!existsSync(dir), "no films in the e2e directory (E2E_FILMS)");
test.use({
  launchOptions: [
    async ({ browserName }, use) => {
      const args = [
        "--enable-unsafe-webgpu",
        "--use-webgpu-adapter=swiftshader",
        "--enable-features=Vulkan",
        "--use-vulkan=swiftshader",
        "--use-angle=swiftshader",
        "--ignore-gpu-blocklist",
      ];
      await use(browserName === "chromium" ? { args } : {});
    },
    { scope: "worker" },
  ],
});

let server: Awaited<ReturnType<typeof startTestServer>>;
test.beforeAll(async () => {
  server = await startTestServer({ dir, port: PORTS.films });
});
test.afterAll(() => server?.close());

/** Opens the page and presses Run: the document in which the film is drawn. */
async function film(page: Page) {
  await openPage(page, `${server.url}/film.html`);
  await page.locator("html").evaluate((html) => {
    html.style.colorScheme = "dark";
  });
  await page
    .locator("#film")
    .getByRole("button", { name: /^Run(:|$)/ })
    .click();
  return page.frameLocator("#film iframe.pg-render-frame").frameLocator("iframe");
}

/** What the test keeps in the film's document. */
interface Drawn {
  device: GPUDevice;
  /** A number for each picture that was drawn. */
  pictures: number[];
}
declare global {
  var drawn: Drawn;
}

/** In each document: leaves the player's compute shaders out, and counts what it draws. */
function watch(): void {
  if (!("GPUDevice" in globalThis)) return;
  const pictures: number[] = [];
  const { createComputePipeline } = GPUDevice.prototype;
  GPUDevice.prototype.createComputePipeline = function ({ layout }) {
    globalThis.drawn = { device: this, pictures };
    const module = this.createShaderModule({ code: "@compute @workgroup_size(1) fn main() {}" });
    return createComputePipeline.call(this, { layout, compute: { module } });
  };
  let sum = 0;
  const { writeBuffer, submit } = GPUQueue.prototype;
  GPUQueue.prototype.writeBuffer = function (buffer, at, data, from = 0, size) {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    for (const byte of bytes) sum = (Math.imul(sum, 31) + byte) | 0;
    writeBuffer.call(this, buffer, at, data, from, size);
  };
  GPUQueue.prototype.submit = function (commands) {
    submit.call(this, commands);
    pictures.push(sum);
    sum = 0;
  };
}

test("a scene plays, and the reader moves it", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "no WebGPU without a graphics card");
  test.setTimeout(300_000);
  await page.addInitScript(watch);
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!/^(blob|data|about):/.test(url) && !url.startsWith(server.url)) elsewhere.push(url);
  });
  const body = await film(page);
  const picture = body.getByRole("img", {
    name: "Small, an animation of 2 seconds: A square moves.",
  });
  await expect(picture).toBeVisible({ timeout: 180_000 });
  // The page is dark: the browser paints white behind a document that does not say that it is too.
  expect(await body.locator("html").evaluate((html) => getComputedStyle(html).colorScheme)).toBe(
    "dark",
  );
  const slider = body.getByRole("slider", { name: "Position in the animation" });
  const at = async () => Number(await slider.inputValue());
  /** What was drawn since the last question. */
  const pictures = () => body.locator("body").evaluate(() => globalThis.drawn.pictures.splice(0));

  // It plays once by itself, and no more is drawn at its end.
  await expect(body.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(body.getByRole("button", { name: "Play" })).toBeVisible({ timeout: 30_000 });
  await expect(slider).toHaveAttribute("aria-valuetext", "0:02.0 of 0:02.0");
  expect(new Set(await pictures()).size).toBeGreaterThan(5);
  await page.waitForTimeout(300);
  expect(await pictures()).toEqual([]);

  // All of it is in sight: a long output scrolls in itself.
  const output = page.locator('#film .pg-output[data-output="run"]');
  expect(await output.evaluate((o) => o.scrollHeight - o.clientHeight)).toBe(0);

  // The keys: each time has a picture of its own.
  const press = async (key: string) => {
    await slider.press(key);
    return pictures();
  };
  const start = await press("Home");
  await expect(body.getByText("To the right")).toBeVisible();
  const later = await press("ArrowRight");
  expect(await at()).toBeCloseTo(0.05);
  expect(later).not.toEqual(start);
  expect(await press("ArrowLeft")).toEqual(start);
  await press("Space");
  await expect(body.getByRole("button", { name: "Pause" })).toBeVisible();
  // The picture stops it and starts it.
  await picture.click();
  await expect(body.getByRole("button", { name: "Play" })).toBeVisible();
  const stopped = await at();
  expect(stopped).toBeGreaterThan(0);
  await press("End");
  await body.getByRole("button", { name: "Start again" }).click();
  await expect.poll(at).toBeLessThan(1);
  await expect.poll(at, { timeout: 30_000 }).toBeGreaterThan(1.99);

  // On a narrow page nothing is cut off.
  await page.setViewportSize({ width: 344, height: 700 });
  await expect
    .poll(() => body.locator("html").evaluate((html) => html.scrollWidth - html.clientWidth))
    .toBe(0);
  await expect.poll(async () => (await pictures()).length).toBeGreaterThan(0);

  // A reader who wants less motion sees the last picture, and nothing moves.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#film").getByRole("button", { name: "Run", exact: true }).click();
  await expect.poll(async () => (await pictures().catch(() => [])).length).toBeGreaterThan(0);
  await expect(body.getByRole("button", { name: "Play" })).toBeVisible();
  expect(await at()).toBeGreaterThan(1.99);

  // The browser may take the graphics device away.
  await body.locator("body").evaluate(() => globalThis.drawn.device.destroy());
  await expect(body.getByRole("status")).toHaveText(/^Small, .* The browser took the graphics/);
  expect(elsewhere).toEqual([]);
});

test("without WebGPU the page says which browsers have it", { tag: "@cross-browser" }, async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "chromium", "it has WebGPU here");
  test.setTimeout(300_000);
  const body = await film(page);
  await expect(body.getByRole("status")).toHaveText(
    /^Small, an animation of 2 seconds: A square moves\. This browser cannot draw .* WebGPU/,
    { timeout: 180_000 },
  );
});
