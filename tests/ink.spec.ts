import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const STORY = `VAR lamp = false
-> path
=== path ===
A path leads into the dark.
* [Take the lamp]
  ~ lamp = true
  -> path
* {lamp} [Go in] -> cave
=== cave ===
You see the cave.
-> END
`;

test.skip(!hasPackage("ink"), "the ink package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("a story is played by its buttons, back and from the start; an edit asks for a new run, and an arrow to nowhere is underlined", async ({
  page,
}) => {
  await openHarness(page);
  await page.evaluate(async (code) => {
    await window.harness.load("ink");
    await window.harness.playground("ink", "story", { code });
  }, STORY);
  const playground = page.locator("#story");
  const button = (name: string) => playground.getByRole("button", { name, exact: true });
  const lines = playground.getByText("A path leads into the dark.", { exact: true });

  await button("Run").click();
  await button("Take the lamp").click();
  await expect(playground.getByRole("row", { name: "lamp true" })).toBeVisible();
  await button("Go in").click();
  await expect(playground).toContainText("The end. 2 choices made, the last: Go in");
  await button("Back").click();
  await expect(button("Go in")).toBeVisible();
  await expect(playground).not.toContainText("The end.");
  await button("Start again").click();
  await expect(playground.getByRole("row", { name: "lamp false" })).toBeVisible();
  // The line in the editor, and the one that the story has told since.
  await expect(lines).toHaveCount(2);

  await playground.getByRole("tab", { name: "Map" }).click();
  await expect(playground.locator("svg").getByText("cave", { exact: true })).toBeVisible();

  await playground.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("-> house\n");
  await expect(playground.locator(".cm-lintRange-error")).toHaveText("-> house");
  await playground.getByRole("tab", { name: "Story" }).click();
  await expect(button("Take the lamp")).toBeDisabled();
});
