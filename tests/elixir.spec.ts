import { openPage } from "@paidia/core/testing";
import { expect, test } from "@playwright/test";
import { LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";
import { isolatedSite, variant } from "./variant.ts";

test.skip(
  !hasPackage("elixir"),
  "the Elixir package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

// It needs an isolated frame, which the harness page does not open: the element's page.
test("Elixir runs a program, formats it, explains it, and marks what is wrong", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "only Chromium isolates the frame");
  test.setTimeout(300_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  await openPage(page, `${FULL}/elixir.html`);
  const program = page.locator("#program");
  const code = program.locator(".cm-content");
  const output = program.locator(".pg-output");
  await expect(code).toBeVisible();
  await expect(program.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();
  await program.locator(".pg-run").click();
  await expect(output).toContainText("area 9", { timeout: 120_000 });
  await expect(output).toContainText("55");
  expect(await variant(program)).toMatchObject({ index: 0, lacks: [] });

  // The page's tests, by ExUnit.
  await program.getByRole("button", { name: "Check" }).click();
  await expect(output).toContainText("no function clause matching in Shape.area/1", {
    timeout: 60_000,
  });
  const checks = program.evaluate(async (element) => {
    type Pg = { snapshot: { checks?: unknown } };
    return (await (element as unknown as { ready: Promise<Pg> }).ready).snapshot.checks;
  });
  expect(await checks).toEqual({ ok: false, passed: 1, total: 2 });

  // Elixir's own formatter.
  await program.getByRole("button", { name: "Format" }).click();
  await expect(code).toContainText("side * side", { timeout: 60_000 });

  /** Replaces the program. A click would wait behind the hover's box. */
  const write = async (text: string) => {
    await code.focus();
    await page.keyboard.press("ControlOrMeta+a");
    // Text put in the place of coloured text would take an inline style from Chromium.
    await page.keyboard.press("Backspace");
    await page.keyboard.insertText(text);
  };

  // An error of the compiler's, found by the run: its text, and its place.
  await write("defmodule A do\n  def f(x), do: y + 1\nend\n");
  await program.locator(".pg-run").click();
  await expect(output).toContainText('undefined variable "y"', { timeout: 60_000 });
  await expect(output).toContainText("main.exs:2:17");
  await expect(output.getByText("Go to line 2").first()).toBeVisible();

  // Hover, and an error of syntax as the text changes.
  await write("Enum.reverse([1, 2])\n");
  await program.locator(".cm-line").first().getByText("reverse").hover();
  await expect(program.locator(".cm-tooltip-hover")).toContainText("Returns a list of elements", {
    timeout: 30_000,
  });
  await write("Enum.map([1, 2]\n");
  await expect(program.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  // A print longer than one message arrives whole.
  await write(`IO.write(String.duplicate("x", ${LONG}))\n`);
  await program.locator(".pg-run").click();
  await expect
    .poll(
      () =>
        program.evaluate(async (element) => {
          type Output = { status?: string; items?: { data: { text?: string } }[] };
          type Snapshot = { outputs: Record<string, Output> };
          type Pg = { select<T>(pick: (s: Snapshot) => T): { get(): T } };
          const pg = await (element as unknown as { ready: Promise<Pg> }).ready;
          const { status, items } = pg.select((s) => s.outputs["run"] ?? {}).get();
          const printed = (items ?? []).reduce((n, i) => n + (i.data.text ?? "").length, 0);
          return `${status} ${printed}`;
        }),
      { timeout: 120_000 },
    )
    .toBe(`ok ${LONG}`);

  expect(violations, violations.join("\n")).toEqual([]);
});

test("Elixir says that it cannot run where the frame has no threads, and runs on an isolated page", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  test.skip(browserName === "chromium", "Chromium isolates the frame");
  test.setTimeout(300_000);
  await openPage(page, `${FULL}/elixir.html`);
  const program = page.locator("#program");
  await expect(program.locator(".cm-content")).toBeVisible();
  await program.locator(".pg-run").click();
  await expect(program).toContainText("cannot run here", { timeout: 60_000 });

  const site = await isolatedSite();
  await openPage(page, `${site.url}/elixir.html`);
  await expect(program.locator(".cm-content")).toBeVisible();
  await program.locator(".pg-run").click();
  await expect(program.locator(".pg-output")).toContainText("area 9", { timeout: 120_000 });
  await site.close();
});
