import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///sml/main.sml";
const PROGRAM = [
  "fun double n = n * 2",
  "val six = double 3",
  'val () = print "Hello from SML\\n"',
  "",
].join("\n");

test.skip(
  !hasPackage("sml"),
  "the Standard ML package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Standard ML runs a program, answers hover and completion, and shows a type error", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("sml"));

  await page.evaluate(({ uri, text }) => window.harness.editor("sml", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-sml");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: each declaration's bindings, and what the program printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from SML/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
    status: string;
    streamed: unknown;
  };
  expect(ran.status).toBe("ok");
  const printed = JSON.stringify(ran.streamed);
  expect(printed).toContain("val double = fn : int -> int");
  expect(printed).toContain("val six = 6 : int");

  // An uncaught exception: the declarations before it keep their output.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///sml/boom.sml";
    window.harness.open("sml", uri, 'val () = print "before\\n"\nval x = 1 div 0\n');
    const { streamed, result } = await window.harness.run("sml", uri);
    return { status: result.status, text: JSON.stringify([streamed, result.items]) };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.text).toContain("uncaught exception Div");

  // A type error ends the run with a diagnostic, and no program output.
  const bad = await page.evaluate(async () => {
    const uri = "playground:///sml/bad.sml";
    window.harness.open("sml", uri, 'val ok = 1\nval bad = ok ^ "a"\n');
    const { result } = await window.harness.run("sml", uri);
    return { status: result.status, text: JSON.stringify(result.items) };
  });
  expect(bad.status).toBe("error");
  expect(bad.text).toContain("diagnostics");
  expect(bad.text).toContain('"line":1');

  // The `types` output: every declaration with its type, linked to its range.
  const types = await page.evaluate(async (uri) => {
    const { result } = await window.harness.run("sml", uri, "types");
    return JSON.stringify(result);
  }, URI);
  expect(types).toContain("val double : int -> int");
  expect(types).toContain("val six : int");

  // Hover: the type of `double`, as the toplevel prints it.
  const hover = await page.evaluate((uri) => window.harness.hover("sml", uri, 1, 14), URI);
  expect(JSON.stringify(hover)).toContain("val double : int -> int");

  // Completion: the members of a Basis structure.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("val n = List.le");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("length", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.type("ngth [1]\n");

  // A type error: SOSML's diagnostic under the text.
  await page.keyboard.type('val bad : int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  await expectLongPrint(
    page,
    "sml",
    "playground:///sml/long.sml",
    `fun double (s, 0) = s\n  | double (s, n) = double (s ^ s, n - 1)\n(* 16 Mi and 1 Mi: SOSML interprets, and a doubling is fast there. *)\nval () = let val mi = double ("x", 20) in print (double (mi, 4) ^ mi) end\n`,
  );

  expect(violations, violations.join("\n")).toEqual([]);
});
