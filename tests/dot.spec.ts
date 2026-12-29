/**
 * Graphviz (docs/plan.md L110): a Run draws the graph, which then follows the typing; the reader chooses
 * another layout; the node at the cursor is marked in the drawing; a mistake is underlined.
 */
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

test.skip(!hasPackage("dot"), "the dot package is not in the e2e directory (PLAYGROUND_PACKAGES)");

const GRAPH = "digraph {\n  a -> b\n  b -> c -> a\n}";

test("a graph is drawn, follows the text, leads to it and takes another layout", async ({
  page,
}) => {
  await openPage(page, `${FULL}/files.html`);
  await page.evaluate((text) => {
    const playground = document.createElement("paidia-playground");
    playground.setAttribute("language", "graphviz");
    playground.setAttribute("base", "/");
    playground.setAttribute("inputs", "options");
    playground.textContent = text;
    document.querySelector("main")?.append(playground);
  }, GRAPH);
  const playground = page.locator("paidia-playground");
  await expect(playground.locator("[class*=pg-t-]").first()).toBeAttached();

  await playground.locator(".pg-run").click();
  const drawing = playground.locator(".pg-output img:visible");
  await expect(drawing).toHaveAttribute("alt", "A directed graph with 3 nodes and 3 edges", {
    timeout: 30_000,
  });
  const size = () =>
    drawing.evaluate(({ naturalWidth: x, naturalHeight: y }: HTMLImageElement) => [x, y]);
  const [width = 0, height = 0] = await size();
  expect(height).toBeGreaterThan(width);

  // Each picture has an address of its own.
  const src = await drawing.getAttribute("src");
  await playground.getByText("circo: in circles").click();
  await playground.locator(".pg-run").click();
  await expect(drawing).not.toHaveAttribute("src", src ?? "");
  await expect.poll(async () => (await size())[0]).toBeGreaterThan(width);

  await playground.locator(".cm-line").nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" -> d [color=blu]");
  await expect(drawing).toHaveAttribute("alt", "A directed graph with 4 nodes and 4 edges");
  await expect(playground.locator(".cm-lintRange-warning").first()).toHaveText("blu", {
    timeout: 30_000,
  });
  await expect(playground.locator(".pg-area")).toHaveCount(4);
  await page.keyboard.press("Home");
  await expect(playground.locator(".pg-area.pg-linked")).toHaveAccessibleName("a");
});
