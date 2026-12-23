/**
 * The repository's own site (site/, the framework's docs/plan.md D36) in three browsers,
 * under the strict page policy its _headers sets (the test server sends the
 * same): the home page's playgrounds run, every language has a page with its
 * examples, a notebook's results are those the build computed, and nothing pushes a phone's screen
 * sideways.
 *
 * Needs E2E_DOCS (the built site) and E2E_LANGUAGES (the ids of modules/flake-module.nix's
 * `packageIds`; a language that runs only on a remote, Lean, is not among them), which the `e2e`
 * check and command set.
 */
import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { DOCS } from "./sites.ts";

test.skip(!process.env["E2E_DOCS"], "no site (E2E_DOCS)");

const LANGUAGES = (process.env["E2E_LANGUAGES"] ?? "").split(" ").filter(Boolean);

const violations = (page: Page) => {
  const found: string[] = [];
  // A violation of the page's policy, Trusted Types included, in a browser that only reports it as an event.
  void page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`Content-Security-Policy: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to|Trusted.?(Types|HTML|Script)/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      found.push(text);
  });
  return found;
};

test("the home page's JavaScript playground runs", async ({ page }) => {
  const found = violations(page);
  await openPage(page, `${DOCS}/`);
  const js = page.locator('paidia-playground[language="javascript"]');
  await expect(js.locator(".pg-run")).toHaveText(/^Run \([\d.]+ (kB|MB)\)$/);
  await js.locator(".pg-run").click();
  await expect(js.locator(".pg-output")).toContainText("Hello, playgrounds!", { timeout: 60_000 });
  expect(found, found.join("\n")).toEqual([]);
});

test("every language has a page of examples, and no page reports a policy violation", async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${DOCS}/languages/`);
  const links = page.locator(".languages a");
  // Every package of the repository's list (E2E_LANGUAGES), and no template or test package.
  const pages = LANGUAGES.map((id) => `/languages/${id}/`);
  await expect(links).toHaveCount(pages.length);
  const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  expect(hrefs.sort()).toEqual(pages.sort());
  for (const href of hrefs) {
    await openPage(page, `${DOCS}${href}`);
    await expect(page.locator("paidia-playground .pg-run").first()).toBeVisible();
  }
  expect(found, found.join("\n")).toEqual([]);
  // The server enforces Trusted Types: a plain string into a sink is refused here.
  const refused = await page.evaluate(() => {
    try {
      document.createElement("div").innerHTML = "<b>x</b>";
      return false;
    } catch {
      return true;
    }
  });
  expect(refused, "Trusted Types are not enforced").toBe(true);
});

test("the input example of each language that reads input has fields, and the others have none", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.setTimeout(180_000);
  const violations_ = violations(page);
  await openPage(page, `${DOCS}/languages/python/`);
  const input = page.locator('paidia-playground[label="Input and arguments"]');
  await input.scrollIntoViewIfNeeded();
  const fields = input.locator(".pg-input");
  await expect(fields).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("paidia-playground .pg-input")).toHaveCount(1);
  await fields.getByLabel("Input").fill("Ada");
  await fields.getByLabel("Arguments").fill("'two words' three");
  await input.locator(".pg-run").click();
  await expect(input.locator(".pg-output")).toContainText("Hello, Ada!", { timeout: 120_000 });
  await expect(input.locator(".pg-output")).toContainText("['two words', 'three']");
  expect(violations_, violations_.join("\n")).toEqual([]);
});

test("a language page names the requests its server answers, and no other", async ({ page }) => {
  await openPage(page, `${DOCS}/languages/koka/`);
  const toolbar = page.locator("paidia-playground").first().locator(".pg-toolbar");
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Format" })).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "Rename" })).toHaveCount(0);
  await openPage(page, `${DOCS}/languages/python/`);
  const python = page.locator("paidia-playground").first().locator(".pg-toolbar");
  await expect(python).toBeVisible();
  await expect(python.getByRole("button", { name: "Code actions" })).toHaveCount(0);
});

test("Run fills every output Run produces: a logic's verdict, proof and countermodel (D56)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openPage(page, `${DOCS}/languages/logic/`);
  const playground = page.locator("paidia-playground").first();
  await playground.locator(".pg-run").click();
  await expect(playground.locator(".pg-output")).toContainText("valid in classical logic");
  // The other panes were filled by the same Run, not by their tabs.
  await playground.getByRole("tab", { name: "Proof" }).click();
  await expect(playground.locator(".pg-output .pg-item-tree")).toBeVisible();
  await playground.getByRole("tab", { name: "Countermodel" }).click();
  await expect(playground.locator(".pg-output")).toContainText("no countermodel");
});

test("a notebook shows the results the build computed, and Run gives the same (L66)", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const found = violations(page);
  await openPage(page, `${DOCS}/notebook/`);
  for (const [session, last] of [
    ["python", "19.9 °C"],
    ["ocaml", "[3.14159265358979312; 4.]"],
  ] as const) {
    const cells = page.locator(`paidia-playground[session="${session}"]`);
    await expect(cells).toHaveCount(3);
    const outputs = cells.locator(".pg-output");
    await expect(outputs).toHaveCount(3);
    await expect(outputs.last()).toContainText(last);
    const computed = await outputs.allInnerTexts();
    expect(computed.every((text) => text.trim() !== "")).toBe(true);
    // The last cell's Run runs first the two it builds on.
    await cells.last().locator(".pg-run").click();
    await expect(cells.last().locator(".pg-session")).toContainText("3 runs", { timeout: 180_000 });
    await expect.poll(() => outputs.allInnerTexts()).toEqual(computed);
  }
  expect(found, found.join("\n")).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("nothing pushes the page sideways", async ({ page }) => {
    for (const path of ["/", "/languages/", "/languages/koka/", "/notebook/"]) {
      await openPage(page, `${DOCS}${path}`);
      await expect(page.locator("main")).toBeVisible();
      const { overflow, wide } = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        // What sticks out, shadow roots included, to say why if anything does.
        const all: Element[] = [];
        const walk = (root: Document | ShadowRoot) => {
          for (const e of root.querySelectorAll("*")) {
            all.push(e);
            if (e.shadowRoot) walk(e.shadowRoot);
          }
        };
        walk(document);
        // Text can overflow while its element does not: measure its lines too.
        const texts = new Set<Element>();
        const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = text.nextNode(); n; n = text.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(n);
          if (range.getBoundingClientRect().right > width && n.parentElement)
            texts.add(n.parentElement);
        }
        const wide = [...all.filter((e) => e.getBoundingClientRect().right > width), ...texts]
          .map(
            (e) => `${e.tagName.toLowerCase()}.${e.className} ${e.getBoundingClientRect().right}`,
          )
          .slice(0, 8);
        return { overflow: document.documentElement.scrollWidth - width, wide };
      });
      expect(overflow, `${path}: ${wide.join(", ")}`).toBe(0);
    }
  });
});
