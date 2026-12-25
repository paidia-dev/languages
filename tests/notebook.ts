/**
 * A notebook of three cells in one session (docs/plan.md L66), a page that tests/prepare.ts writes
 * for each language with sessions, and what its spec expects of it: a cell sees what the ones
 * before it define, the editor too where `depends-on` names them, a cell run again works on what
 * is there, and a playground beside them sees nothing. A fourth cell of the session that names
 * no other knows their names in the editor all the same.
 */
import type { Locator, Page } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

interface Notebook {
  /** The cells, each of which builds on the one before it. The second is made to run again. */
  cells: [string, string, string];
  /** What the third shows after one run of the second, and after two. */
  once: string;
  twice: string;
  /** What a playground without a session says about the third cell's code. */
  alone: string;
  /** Typed after the third cell's code: it has one unknown name, `nope`. */
  wrong: string;
}

const AREAS: Notebook = {
  cells: [
    "let radii = ref [ 1; 2 ]\nlet area r = 3 * r * r",
    "let () = radii := !radii @ [ List.length !radii + 1 ]",
    "List.map area !radii",
  ],
  once: "- : int list = [3; 12; 27]",
  twice: "- : int list = [3; 12; 27; 48]",
  alone: "Unbound value",
  wrong: " @ nope",
};

export const NOTEBOOKS: Record<string, Notebook> = {
  ocaml: AREAS,
  oxcaml: AREAS,
  python: {
    cells: [
      "import math\n\nradii = [1, 2]",
      "radii.append(len(radii) + 1)",
      "[round(math.pi * r**2, 1) for r in radii]",
    ],
    once: "[3.1, 12.6, 28.3]",
    twice: "[3.1, 12.6, 28.3, 50.3]",
    alone: "NameError",
    wrong: " + nope",
  },
};

/** The page's body, for tests/prepare.ts. */
export function notebookBody(language: string, { cells }: Notebook): string[] {
  const ids = ["first", "second", "third"];
  const cell = (id: string, attributes: string, code: string) =>
    [
      `<paidia-playground id="${id}" language="${language}" base="/"${attributes}>`,
      `<pre><code>${code.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}`,
      "</code></pre>",
      "</paidia-playground>",
    ].join("\n");
  return [
    ...cells.map((code, i) =>
      cell(ids[i] as string, ` session="nb"${i === 0 ? "" : ` depends-on="${ids[i - 1]}"`}`, code),
    ),
    // The same session, and no `depends-on`: the editor reads the earlier cells all the same (D201).
    cell("later", ` session="nb"`, cells[2]),
    cell("alone", "", cells[2]),
  ];
}

const run = (playground: Locator) =>
  // Before the first download the button also names its size ("Run: downloads …").
  playground.getByRole("button", { name: /^Run(:|$)/ }).click();

/** The test of a language's notebook, in every browser. */
export function testNotebook(language: keyof typeof NOTEBOOKS & string, name: string): void {
  test(`${name}: the cells of a notebook share one session`, async ({ page }: { page: Page }) => {
    test.skip(!hasPackage(language), `the package ${language} is not in the e2e directory`);
    test.setTimeout(300_000);
    const { once, twice, alone, wrong } = NOTEBOOKS[language] as Notebook;
    await openPage(page, `${FULL}/notebook-${language}.html`);
    const [second, third, other] = ["#second", "#third", "#alone"].map((id) =>
      page.locator(id),
    ) as [Locator, Locator, Locator];
    const chip = third.locator(".pg-session");

    await test.step("Run on the last cell runs first those it builds on", async () => {
      await run(third);
      await expect(third.locator(".pg-output")).toContainText(once, { timeout: 180_000 });
      await expect(chip).toContainText("Session nb · 3 runs");
    });

    await test.step("a cell run again works on what is there", async () => {
      await run(second);
      await expect(chip).toContainText("Session nb · 4 runs", { timeout: 60_000 });
      await run(third);
      await expect(third.locator(".pg-output")).toContainText(twice, { timeout: 60_000 });
    });

    await test.step("a playground without the session sees none of it", async () => {
      await run(other);
      await expect(other.locator(".pg-output")).toContainText(alone, { timeout: 60_000 });
    });

    await test.step("a cell of the session that names no other knows the earlier ones", async () => {
      const later = page.locator("#later");
      await later.locator(".cm-content, .pg-code").first().click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.insertText(wrong);
      const marks = later.locator(".cm-lintRange-error");
      // Only the unknown name is marked: the earlier cells' names are not.
      await expect(marks.first()).toBeAttached({ timeout: 120_000 });
      await expect.poll(async () => (await marks.allTextContents()).join("")).toBe("nope");
      await page.keyboard.press("ControlOrMeta+z");
    });

    await test.step("the editor knows the cells that depends-on names", async () => {
      await third.locator(".cm-content, .pg-code").first().click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.insertText(wrong);
      const marks = third.locator(".cm-lintRange-error");
      await expect(marks.first()).toBeAttached({ timeout: 120_000 });
      // The colouring splits a mark, if it is there first.
      await expect.poll(async () => (await marks.allTextContents()).join("")).toBe("nope");
    });

    await test.step("after Reset session everything runs anew", async () => {
      await page.keyboard.press("ControlOrMeta+z");
      await chip.getByRole("button", { name: "Reset session" }).click();
      await expect(chip).toContainText("Session nb · 0 runs");
      await run(third);
      await expect(third.locator(".pg-output")).toContainText(once, { timeout: 60_000 });
    });
  });
}
