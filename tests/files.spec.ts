/**
 * The files beside the code (docs/plan.md L91): the package's example with files, on a page. Its run
 * prints what it should. The editor marks the code once a file is wrong, and nothing once it is right again.
 * `checks.<id>-files` asks more of each language, under Node.js.
 */
import { openPage } from "@paidia/core/testing";
import { expect, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";

interface File {
  name: string;
  text: string;
}
type Playground = HTMLElement & {
  files: File[];
  playground: { snapshot: { diagnostics: { severity?: number; message: string }[] } };
};

/** The file that the program imports, which is then no text of the language. */
const LANGUAGES = {
  c: "inventory.h",
  cpp: "inventory.hpp",
  haskell: "Inventory.hs",
  java: "Item.java",
  javascript: "inventory.js",
  python: "inventory.py",
  typescript: "inventory.ts",
};

for (const [id, imported] of Object.entries(LANGUAGES))
  test(`${id}: a run and the editor have the files beside the code`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    test.skip(!hasPackage(id), "the package is not in the e2e directory");
    test.setTimeout(600_000);
    await openPage(page, `${FULL}/files.html`);
    const { expected, given } = await page.evaluate(async (id) => {
      const read = async (path: string) => (await fetch(path)).text();
      const index = JSON.parse(await read("index.json"));
      const { path } = index.packages.find((p: { id: string }) => p.id === id);
      const { examples } = JSON.parse(await read(`${path}manifest.json`));
      const example = examples.find((e: { files?: unknown }) => e.files);
      const playground = document.createElement("paidia-playground") as Playground;
      playground.setAttribute("language", id);
      playground.setAttribute("base", "/");
      playground.textContent = await read(path + example.path);
      const given: File[] = await Promise.all(
        example.files.map(async (f: { path: string; source: string }) => ({
          name: f.path,
          text: await read(path + f.source),
        })),
      );
      playground.files = given;
      document.querySelector("main")?.append(playground);
      return { expected: await read(path + (example.expected.run ?? example.expected)), given };
    }, id);

    const playground = page.locator("paidia-playground");
    const output = playground.locator(".pg-output");
    await playground.locator(".pg-run").click();
    await expect(output).toHaveAttribute("data-status", "ok", { timeout: 300_000 });
    for (const line of expected.trim().split("\n")) await expect(output).toContainText(line);

    await playground.locator(".cm-content").click();
    const errors = () =>
      playground.evaluate((el) =>
        (el as Playground).playground.snapshot.diagnostics
          .filter(({ severity }) => severity === 1)
          .map(({ message }) => message.split("\n")[0]),
      );
    const give = (text?: string) =>
      playground.evaluate(
        (el, { given, imported, text }) => {
          (el as Playground).files = given.map((f) =>
            f.name === imported && text !== undefined ? { ...f, text } : f,
          );
        },
        { given, imported, text },
      );
    const slow = { timeout: 300_000 };
    await give("?! (\n");
    await expect.poll(errors, slow).toContainEqual(expect.stringContaining(`${imported}:`));
    if (/script$/.test(id)) {
      // No language server says this: the worker asks the run's compiler, which for TypeScript has to start.
      await give('import "./main.js";\n');
      await expect.poll(errors, slow).toContainEqual(expect.stringContaining("in a circle"));
    }
    await give();
    await expect.poll(errors, slow).toEqual([]);
  });

/** Under Node.js nothing comes between the steps of a compile: `cpp-behaviour` asks it where a file is fetched. */
test("c: two programs that start together have their own files", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.skip(!hasPackage("c"), "the package is not in the e2e directory");
  test.setTimeout(600_000);
  await openPage(page, `${FULL}/files.html`);
  const names = ["one", "two"];
  await page.evaluate((names) => {
    for (const name of names) {
      const playground = document.createElement("paidia-playground") as Playground;
      playground.setAttribute("language", "c");
      playground.setAttribute("base", "/");
      playground.textContent = '#include <stdio.h>\n#include "who.h"\nint main() { puts(WHO); }\n';
      playground.files = [{ name: "who.h", text: `#define WHO "I am ${name}"\n` }];
      document.querySelector("main")?.append(playground);
    }
  }, names);
  const runs = page.locator(".pg-run");
  await expect(runs).toHaveCount(names.length);
  await runs.evaluateAll((buttons) => {
    for (const button of buttons) (button as HTMLElement).click();
  });
  for (const [at, name] of names.entries()) {
    const output = page.locator("paidia-playground").nth(at).locator(".pg-output");
    await expect(output).toHaveAttribute("data-status", "ok", { timeout: 300_000 });
    await expect(output).toContainText(`I am ${name}`);
  }
});
