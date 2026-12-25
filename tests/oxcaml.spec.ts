/**
 * The OxCaml package in real browsers (the framework's docs/plan.md D25), with the full
 * headers and with none: the WebAssembly toplevel runs a program that uses
 * modes, and the editor colours OxCaml's keywords and underlines a mode error;
 * with the WebAssembly probes forced to fail, or a module that does not
 * compile, the JavaScript toplevel does the same. Skipped where the package was not built in (PLAYGROUND_PACKAGES).
 */
import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { testNotebook } from "./notebook.ts";
import { FULL, NONE } from "./sites.ts";

const SITES = {
  "full headers": FULL,
  "no headers": NONE,
} as const;

const URI = "playground:///oxcaml/main.ml";

const PROGRAM = [
  "let sum (local_ xs : int list) =",
  "  let rec go acc (local_ xs : int list) =",
  "    match xs with [] -> acc | x :: rest -> go (acc + x) rest",
  "  in",
  "  go 0 xs",
  "",
  'let () = Printf.printf "sum = %d\\n" (sum (stack_ [ 1; 2; 3; 4 ]))',
  "",
].join("\n");

/** A local value that is returned: OxCaml's error, not OCaml's. */
const ESCAPES = ["let counter () =", "  let r = local_ ref 0 in", "  r", ""].join("\n");

/** The text an output printed, as the host would show it. */
const printed = (items: { kind: string; data: unknown }[]) =>
  items
    .map((i) => (i.kind === "text/plain" ? String(i.data) : (i.data as { text: string }).text))
    .join("|");

async function open(page: Page, site: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, `${site}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  return errors;
}

for (const [mode, site] of Object.entries(SITES)) {
  test.describe(mode, () => {
    test.beforeAll(async () => {
      const index = (await (await fetch(`${site}/index.json`)).json()) as {
        packages: { id: string }[];
      };
      test.skip(
        !index.packages.some((p) => p.id === "oxcaml"),
        "the OxCaml package is not built in",
      );
    });

    test("WebAssembly: the editor colours modes and underlines a mode error, and a program runs", async ({
      page,
    }) => {
      const violations: string[] = [];
      page.on("console", (m) => {
        const text = m.text();
        if (
          /Content.Security.Policy|Refused to/i.test(text) &&
          !/Ignoring .x-frame-options./i.test(text)
        )
          violations.push(text);
      });
      const errors = await open(page, site);
      const download = await page.evaluate(() => window.harness.load("oxcaml"));
      expect(download).toMatchObject({ variant: 0, runtime: "js+wasm" });
      expect(download.bytes).toBeGreaterThan(1_000_000);

      await page.evaluate(
        ([uri, text]) => window.harness.editor("oxcaml", uri as string, text as string),
        ["playground:///oxcaml/escape.ml", ESCAPES],
      );
      const editor = page.locator("#editor-oxcaml");
      await expect(editor.locator(".pg-t-keyword", { hasText: "local_" })).toHaveCount(1);
      await expect(editor.locator(".cm-lintRange-error")).not.toHaveCount(0, { timeout: 60_000 });
      expect(await page.evaluate(() => window.harness.state("oxcaml"))).toMatchObject({
        kind: "ready",
        variant: 0,
      });
      expect(await page.locator("iframe").count()).toBe(1);

      await page.evaluate(
        ([uri, text]) => window.harness.open("oxcaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("oxcaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toContain("sum = 10\n");

      const bad = await page.evaluate(
        async ([uri, text]) => {
          window.harness.open("oxcaml", uri as string, text as string);
          return window.harness.run("oxcaml", uri as string);
        },
        ["playground:///oxcaml/escape-run.ml", ESCAPES],
      );
      expect(bad.result.status).toBe("error");
      expect(JSON.stringify(bad.result.items)).toContain("local");

      await expectLongPrint(
        page,
        "oxcaml",
        "playground:///oxcaml/long.ml",
        `let () = print_string (String.make ${LONG} 'x')\n`,
      );

      expect(errors).toEqual([]);
      expect(violations, violations.join("\n")).toEqual([]);
    });

    test("JavaScript fallback: a module that does not compile makes the variant unavailable", async ({
      page,
    }) => {
      const errors = await open(page, site);
      const download = await page.evaluate(() =>
        window.harness.load("oxcaml", { brokenWasm: true }),
      );
      expect(download).toMatchObject({ variant: 0, runtime: "js+wasm" });
      const state = await page.evaluate(() => window.harness.activate("oxcaml"));
      expect(state).toMatchObject({ kind: "ready", variant: 1 });
      expect(state).toHaveProperty("fallbackInfo");

      await page.evaluate(
        ([uri, text]) => window.harness.open("oxcaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("oxcaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toContain("sum = 10\n");
      // Chromium reports the module's rejection once more, as an uncaught error.
      expect(errors.filter((e) => !/WebAssembly/.test(e))).toEqual([]);
    });

    test("JavaScript fallback: the same program runs when the probes fail", async ({ page }) => {
      const errors = await open(page, site);
      const download = await page.evaluate(() =>
        window.harness.load("oxcaml", { jsFallback: true }),
      );
      expect(download).toMatchObject({ variant: 1, runtime: "js+js" });
      const state = await page.evaluate(() => window.harness.activate("oxcaml"));
      expect(state).toMatchObject({ kind: "ready", variant: 1 });

      await page.evaluate(
        ([uri, text]) => window.harness.open("oxcaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("oxcaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toContain("sum = 10\n");
      expect(errors).toEqual([]);
    });
  });
}

testNotebook("oxcaml", "OxCaml");
