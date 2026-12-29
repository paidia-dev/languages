import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

/** One spec for both packages of languages/qdk: their workers and their module are the same. */
const LANGUAGES = [
  {
    id: "openqasm",
    name: "OpenQASM",
    program:
      'include "stdgates.inc";\nqubit[2] q;\nh q[0];\ncx q[0], q[1];\nbit[2] c = measure q;\n',
    entangles: "cx q[0], q[1];",
    mistake: "nothing q;",
  },
  {
    id: "qsharp",
    name: "Q#",
    program:
      "operation Main() : Result[] {\n    use q = Qubit[2];\n    H(q[0]);\n    CNOT(q[0], q[1]);\n    MResetEachZ(q)\n}\n",
    entangles: "CNOT(q[0], q[1]);",
    mistake: "nothing",
  },
];

for (const { id, name, program, entangles, mistake } of LANGUAGES)
  test.describe(name, () => {
    test.skip(
      !hasPackage(id),
      `the ${id} package is not in the e2e directory (PLAYGROUND_PACKAGES)`,
    );

    test("the results, the circuit and the states are drawn and linked to the code, a mistake is underlined", async ({
      page,
    }) => {
      await openHarness(page);
      await page.evaluate(
        async ({ id, code }) => {
          await window.harness.load(id);
          await window.harness.playground(id, "bell", { code });
        },
        { id, code: program },
      );
      const playground = page.locator("#bell");
      const picture = playground.getByRole("img");
      const drawn = () =>
        expect
          .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
          .toBeGreaterThan(100);

      await playground.getByRole("button", { name: "Run" }).click();
      await expect(picture).toHaveAccessibleName(
        /^The results of 100 runs: \|00⟩ \d+ % \(\d+\), \|11⟩ \d+ % \(\d+\)$/,
      );
      await drawn();

      await playground.getByRole("tab", { name: "Circuit" }).click();
      await expect(picture).toHaveAccessibleName("A circuit of 2 qubits");
      await drawn();
      await playground
        .locator(".pg-area[aria-label='X on qubit 1, controlled by qubit 0']")
        .hover();
      await expect(playground.locator(".cm-content .pg-linked")).toHaveText(entangles);

      await playground.getByRole("tab", { name: "Steps" }).click();
      const next = playground.getByRole("button", { name: "Next" });
      await next.click();
      await next.click();
      await expect(playground.locator(".cm-content .pg-linked")).toHaveText(entangles);
      await expect(playground.locator(".pg-output")).toContainText(/\|11⟩\s*0\.7071/);

      await playground.locator(".cm-content").click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.insertText(mistake);
      await expect(playground.locator(".cm-lintRange-error").first()).toBeAttached();
    });
  });
