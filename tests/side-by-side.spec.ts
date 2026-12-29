/**
 * Two playgrounds of one page and one language, whose program asks for a line while it runs: the first
 * waits for the reader, and the second runs meanwhile (`sideBySide`, docs/plan.md L72). Both run the
 * package's example of input. That runs share nothing else is the conformance kit's to prove.
 */
import type { Locator } from "@playwright/test";
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

/** What a reader answers, whether the program reads to the end of the input, and what it then prints. */
const LANGUAGES: Record<string, { lines: string[]; ends?: true; prints: string }> = {
  arm64: { lines: ["Ada"], prints: "Ada" },
  c: { lines: ["Ada"], ends: true, prints: "Hello, Ada!" },
  "common-lisp": { lines: ["ada"], ends: true, prints: "Hello, Ada!" },
  cpp: { lines: ["Ada"], ends: true, prints: "1 Ada" },
  elixir: { lines: ["Ada"], ends: true, prints: "1 Ada" },
  erlang: { lines: ["Ada"], ends: true, prints: "1 Ada" },
  fortran: { lines: ["Ada"], ends: true, prints: "Hello, Ada!" },
  go: { lines: ["Ada"], prints: "Hello, Ada!" },
  java: { lines: ["9000", "3000"], ends: true, prints: "1 of 2 days" },
  "llvm-ir": { lines: ["a", "b"], ends: true, prints: "Nobody, that is 2 lines." },
  mips: { lines: ["a", "b"], ends: true, prints: "2 lines, 4 characters" },
  python: { lines: ["Canberra", "Ottawa", "Rabat"], prints: "3 of 3" },
  riscv: { lines: ["a", "b"], ends: true, prints: "2 lines, 4 characters" },
  ruby: { lines: ["Ada 9", "Ben 4"], ends: true, prints: "Team 2, 4 points: Ben" },
  "x86-64": { lines: ["Ada"], prints: "Ada" },
  zig: { lines: ["Ada"], ends: true, prints: "Hello, Ada!" },
};

async function answer(playground: Locator, lines: string[]) {
  const ask = playground.locator(".pg-ask");
  for (const line of lines) {
    await expect(ask).toBeVisible();
    await ask.locator(".pg-ask-line").fill(line);
    await ask.locator(".pg-ask-line").press("Enter");
  }
}

for (const [id, { lines, ends, prints }] of Object.entries(LANGUAGES))
  test(`${id}: a program runs while another waits for a line`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    test.skip(!hasPackage(id), "the package is not in the e2e directory");
    test.skip(id === "elixir" && browserName !== "chromium", "Elixir needs a frame with threads");
    test.setTimeout(180_000);
    await openHarness(page);
    await page.evaluate(async (id) => {
      const index = await (await fetch("index.json")).json();
      const { path } = index.packages.find((p: { id: string }) => p.id === id);
      const { examples } = await (await fetch(`${path}manifest.json`)).json();
      const example = examples.find((e: { name: string }) => e.name.startsWith("Input"));
      const code = await (await fetch(`${path}${example.path}`)).text();
      await window.harness.playground(id, "first", { code });
      await window.harness.playground(id, "second", { code });
    }, id);
    const [first, second] = [page.locator("#first"), page.locator("#second")];
    for (const playground of [first, second]) {
      await playground.locator(".pg-run").click();
      await expect(playground.locator(".pg-ask")).toBeVisible({ timeout: 60_000 });
    }
    await answer(second, lines);
    if (ends) await second.getByRole("button", { name: "End of input" }).click();
    await expect(second.locator(".pg-output")).toContainText(prints);
    await expect(first.locator(".pg-ask")).toBeVisible();
    await expect(first.locator(".pg-output")).not.toContainText(prints);
  });
