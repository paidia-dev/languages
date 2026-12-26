import { openPage } from "@paidia/core/testing";
import { expect, openHarness, test } from "./fixture.ts";
import { FULL, hasPackage } from "./sites.ts";
import { isolatedSite, variant } from "./variant.ts";

const URI = "playground:///erlang/main.erl";
const PROGRAM = [
  "main(_) ->",
  "    Self = self(),",
  "    spawn(fun() -> Self ! {sum, lists:sum(lists:seq(1, 10))} end),",
  '    receive {sum, S} -> io:format("sum ~p~n", [S]) end.',
  "",
].join("\n");

test.skip(
  !hasPackage("erlang"),
  "the Erlang package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

// The harness page opens no isolated frame: this is AtomVM, in every browser.
test("Erlang runs a program, and shows a compile error", async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("erlang"));
  await page.evaluate(({ uri, text }) => window.harness.editor("erlang", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-erlang");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: a message from another process.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /sum 55/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An error of the compiler's, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("f() -> lists:rever");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });
});

test("Erlang runs on the BEAM where the frame has threads, and says what AtomVM lacks", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await openPage(page, `${FULL}/erlang.html`);
  const program = page.locator("#program");
  await expect(program.locator(".cm-content")).toBeVisible();
  await program.locator(".pg-run").click();
  const output = program.locator(".pg-output");
  if (browserName === "chromium") {
    await expect(output).toContainText("{match,[{1,1}]} 151", { timeout: 120_000 });
    expect(await variant(program)).toMatchObject({ index: 0, lacks: [], skipped: [] });
  } else {
    await expect(output).toContainText("exception error", { timeout: 120_000 });
    expect(await variant(program)).toMatchObject({
      index: 1,
      lacks: expect.arrayContaining(["regular expressions (re)"]),
      skipped: [{ index: 0, kind: "unmet", requires: ["threads"] }],
    });
    // On a page its site isolates, the BEAM.
    const site = await isolatedSite();
    await openPage(page, `${site.url}/erlang.html`);
    await expect(program.locator(".cm-content")).toBeVisible();
    await program.locator(".pg-run").click();
    await expect(output).toContainText("{match,[{1,1}]} 151", { timeout: 120_000 });
    expect(await variant(program)).toMatchObject({ index: 0, lacks: [], skipped: [] });
    await site.close();
  }
});
