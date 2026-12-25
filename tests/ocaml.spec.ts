/**
 * The OCaml package in real browsers (the framework's docs/plan.md D8, D20), with the full
 * headers and with none: the WebAssembly toplevel runs a program and shows
 * Merlin's diagnostic in the editor; with the WebAssembly probes forced to
 * fail, the JavaScript toplevel does the same in the frame that allows eval.
 * Skipped where the package was not built in (PLAYGROUND_PACKAGES).
 */
import { expectLongPrint, LONG } from "./long-print.ts";
import { testNotebook } from "./notebook.ts";
import { FULL, NONE } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";

const SITES = {
  "full headers": FULL,
  "no headers": NONE,
} as const;

const URI = "playground:///ocaml/main.ml";

const PROGRAM = [
  'let () = print_endline "hello"',
  "let rec fact n = if n <= 1 then 1 else n * fact (n - 1)",
  'let () = Printf.printf "%d\\n" (fact 5)',
  "",
].join("\n");

const EFFECTS = [
  "open Effect",
  "open Effect.Deep",
  "type _ Effect.t += Ask : int Effect.t",
  "let r =",
  "  try_with (fun () -> perform Ask + 1) ()",
  "    { effc = (fun (type a) (e : a Effect.t) ->",
  "        match e with",
  "        | Ask -> Some (fun (k : (a, _) continuation) -> continue k 41)",
  "        | _ -> None) }",
  "",
].join("\n");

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
      test.skip(!index.packages.some((p) => p.id === "ocaml"), "the OCaml package is not built in");
    });

    test("WebAssembly: the editor shows a type error, and a program runs", async ({ page }) => {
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
      const download = await page.evaluate(() => window.harness.load("ocaml"));
      expect(download).toMatchObject({ variant: 0, runtime: "js+wasm" });
      expect(download.bytes).toBeGreaterThan(1_000_000);

      await page.evaluate(
        (uri) => window.harness.editor("ocaml", uri, 'let x : int = "no"\n'),
        "playground:///ocaml/typing.ml",
      );
      const editor = page.locator("#editor-ocaml");
      await expect(editor.locator(".pg-t-keyword").first()).toHaveText("let");
      await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1, { timeout: 45_000 });
      expect(await page.evaluate(() => window.harness.state("ocaml"))).toMatchObject({
        kind: "ready",
        variant: 0,
      });
      expect(await page.locator("iframe").count()).toBe(1);

      await page.evaluate(
        ([uri, text]) => window.harness.open("ocaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("ocaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toBe("hello\n|val fact : int -> int = <fun>|120\n");

      const effects = await page.evaluate(
        async ([uri, text]) => {
          window.harness.open("ocaml", uri as string, text as string);
          return window.harness.run("ocaml", uri as string);
        },
        ["playground:///ocaml/effects.ml", EFFECTS],
      );
      expect(effects.result.status).toBe("ok");
      expect(printed(effects.streamed)).toContain("val r : int = 42");

      await expectLongPrint(
        page,
        "ocaml",
        "playground:///ocaml/long.ml",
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
        window.harness.load("ocaml", { brokenWasm: true }),
      );
      expect(download).toMatchObject({ variant: 0, runtime: "js+wasm" });
      const state = await page.evaluate(() => window.harness.activate("ocaml"));
      expect(state).toMatchObject({ kind: "ready", variant: 1 });
      expect(state).toHaveProperty("fallbackInfo");

      await page.evaluate(
        ([uri, text]) => window.harness.open("ocaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("ocaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toBe("hello\n|val fact : int -> int = <fun>|120\n");
      // Chromium reports the module's rejection once more, as an uncaught error.
      expect(errors.filter((e) => !/WebAssembly/.test(e))).toEqual([]);
    });

    test("JavaScript fallback: the same program runs when the probes fail", async ({ page }) => {
      const errors = await open(page, site);
      const download = await page.evaluate(() =>
        window.harness.load("ocaml", { jsFallback: true }),
      );
      expect(download).toMatchObject({ variant: 1, runtime: "js+js" });
      const state = await page.evaluate(() => window.harness.activate("ocaml"));
      expect(state).toMatchObject({ kind: "ready", variant: 1 });

      await page.evaluate(
        ([uri, text]) => window.harness.open("ocaml", uri as string, text as string),
        [URI, PROGRAM],
      );
      const { streamed, result } = await page.evaluate(
        (uri) => window.harness.run("ocaml", uri),
        URI,
      );
      expect(result.status).toBe("ok");
      expect(printed(streamed)).toBe("hello\n|val fact : int -> int = <fun>|120\n");

      await page.evaluate(
        ([uri, text]) => window.harness.open("ocaml", uri as string, text as string),
        ["playground:///ocaml/bad.ml", "let x : int = true\n"],
      );
      const bad = await page.evaluate(() =>
        window.harness.run("ocaml", "playground:///ocaml/bad.ml"),
      );
      expect(bad.result.status).toBe("error");
      expect(JSON.stringify(bad.result.items)).toContain("This expression");
      expect(errors).toEqual([]);
    });
  });
}

testNotebook("ocaml", "OCaml");
