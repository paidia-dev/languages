import { openPage } from "@paidia/core/testing";
import { expectVerdicts } from "./check-tests.ts";
import { expect, openHarness, test } from "./fixture.ts";
import { expectLongPrint, LONG } from "./long-print.ts";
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
test("Erlang runs a program, answers hover and completion, and shows a compile error", async ({
  page,
}) => {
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

  const run = (name: string, text: string, output?: string) =>
    page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("erlang", uri, text);
        const { streamed, result } = await window.harness.run("erlang", uri, output);
        return {
          status: result.status,
          streamed: JSON.stringify(streamed),
          result: JSON.stringify(result),
        };
      },
      { uri: `playground:///erlang/${name}.erl`, text, output },
    );

  // An exception: what was printed before, Erlang's own text, and a diagnostic at its line.
  const boom = await run("boom", 'main(_) ->\n    io:put_chars("before"),\n    hd([]).\n');
  expect(boom.status).toBe("error");
  expect(boom.streamed).toContain("before");
  expect(boom.result).toContain("exception error: bad argument");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // The processes a run leaves are gone in the next, and a program may end the virtual machine.
  const left = "register(left, spawn(fun() -> timer:sleep(infinity) end))";
  const leaving = `main(_) -> io:format("~p", [whereis(left)]), ${left}.\n`;
  await run("left", leaving);
  expect((await run("left", leaving)).streamed).toContain("undefined");
  const halted = await run("halt", 'main(_) -> io:put_chars("last words"), halt(3).\n');
  expect(halted).toMatchObject({
    status: "error",
    streamed: expect.stringContaining("last words"),
  });
  expect(halted.result).toContain("ended with exit status 3");

  // AtomVM's own EUnit in each browser; `checks.erlang-tests` has the BEAM's.
  await expectVerdicts(page, "erlang", "playground:///erlang/check.erl", {
    code: "total(Xs) -> lists:foldl(fun(X, A) -> X * A end, 1, Xs).\n",
    tests: [
      '-include_lib("eunit/include/eunit.hrl").',
      "one_test() -> ?assertEqual(1, main:total([1])).",
      "two_test() -> ?assertEqual(3, main:total([1, 2])).",
      "text_test() -> ?assertEqual(0, main:total([a])).",
      "",
    ].join("\n"),
    verdicts: [
      "ok one_test",
      "FAIL two_test: expected 3, got 2",
      "FAIL text_test: exception error: an error occurred when evaluating an arithmetic expression",
    ],
    places: ["1 exception error: an error occurred when evaluating an arithmetic expression"],
    browsers: ["chromium", "firefox", "webkit"],
  });

  await expectLongPrint(
    page,
    "erlang",
    "playground:///erlang/long.erl",
    `main(_) -> io:put_chars(binary:copy(<<"x">>, ${LONG})).\n`,
  );

  // The listings, with lines linked to the program's.
  const core = await run("core", PROGRAM, "core");
  expect(core.result).toContain("'main'/1");
  expect(core.result).toContain("mappings");

  // Hover: OTP's documentation of `lists:seq/2`.
  const hover = await page.evaluate((uri) => window.harness.hover("erlang", uri, 2, 49), URI);
  expect(JSON.stringify(hover)).toContain("Returns a sequence of integers");

  // Completion: the functions of `lists`.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("f() -> lists:rever");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("reverse", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");

  // An error of the compiler's, under the text.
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
