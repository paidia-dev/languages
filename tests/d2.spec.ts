/**
 * D2 (docs/plan.md L111): D2's own WebAssembly draws the diagram in the frame, with its fonts and in the
 * page's colours; the boards of a text are steps; a shape leads to the text; the drawing follows the typing.
 */
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

test.skip(!hasPackage("d2"), "the d2 package is not in the e2e directory (PLAYGROUND_PACKAGES)");

const DIAGRAM = "a -> b\nsteps: {\n  more: {b -> c}\n}";

test("a diagram is drawn, board by board, and follows the text", async ({ page }) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((text) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "d2");
    playground.setAttribute("base", "/");
    playground.textContent = text;
    document.querySelector("main")?.append(playground);
  }, DIAGRAM);
  const playground = page.locator("paidia-playground");
  await expect(playground.locator("[class*=pg-t-]").first()).toBeAttached();

  await playground.locator(".pg-run").click();
  const drawing = playground.locator(".pg-output img:visible");
  await expect(drawing).toHaveAttribute("alt", "A diagram with 2 shapes and 1 connection", {
    timeout: 60_000,
  });
  // The browser reads the picture: its size is D2's.
  await expect
    .poll(() => drawing.evaluate((image: HTMLImageElement) => image.naturalHeight))
    .toBeGreaterThan(100);
  await playground.getByRole("button", { name: "Next" }).click();
  await expect(playground.locator(".pg-trace-place")).toHaveText(/more$/);
  await expect(drawing).toHaveAttribute("alt", "A diagram with 3 shapes and 2 connections");

  await playground.getByRole("button", { name: "c", exact: true }).hover();
  await expect(playground.locator(".cm-content .pg-linked")).toHaveText("c");
  await playground.locator(".cm-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type("; d: {shape: foo}");
  await expect(playground.locator(".cm-lintRange-error").first()).toHaveText("foo", {
    timeout: 30_000,
  });
});
