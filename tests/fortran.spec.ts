import { expect, test } from "@playwright/test";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///fortran/main.f90";
const PROGRAM = [
  "program main",
  "  implicit none",
  "  integer :: squares(3), i",
  "",
  "  squares = [(i**2, i=1, 3)]",
  "  print '(3i4)', squares",
  "end program main",
  "",
].join("\n");

test.skip(
  !hasPackage("fortran"),
  "the Fortran package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Fortran runs a program, shows what it becomes, answers hover, and shows errors", async ({
  page,
}) => {
  test.setTimeout(240_000);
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
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("fortran"));

  await page.evaluate(({ uri, text }) => window.harness.editor("fortran", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-fortran");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /"status":"ok".* {3}1 {3}4 {3}9\\n/, {
    timeout: 120_000,
  });

  const run = (name: string, text: string) =>
    page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("fortran", uri, text);
        const { streamed, result } = await window.harness.run("fortran", uri);
        return { status: result.status, text: JSON.stringify([streamed, result.items]) };
      },
      { uri: `playground:///fortran/${name}.f90`, text },
    );

  // An error at run time: what came before it, its words and its line.
  const bounds = await run(
    "bounds",
    "program p\n  integer :: a(2), i\n  i = 3\n  print *, 'before'\n  a(i) = 1\nend program p\n",
  );
  expect(bounds.status).toBe("error");
  expect(bounds.text).toMatch(/before.*index 3 is outside dimension 1 of `a`, 1:2.*"line":4/);

  // Recursion without end, which each engine stops at a depth of its own, and the next run.
  const deep = await run(
    "deep",
    "program p\n  print *, f(1)\ncontains\n  recursive integer function f(n) result(r)\n    integer, intent(in) :: n\n    r = f(n + 1) + 1\n  end function f\nend program p\n",
  );
  expect(deep.text).toContain("The stack is full");
  expect((await run("next", "print *, 42\nend\n")).text).toContain(" 42");

  await expectLongPrint(
    page,
    "fortran",
    "playground:///fortran/long.f90",
    `program p\n  print '(a)', repeat("x", ${LONG})\nend program p\n`,
  );

  const output = (id: string) =>
    page.evaluate(
      async ({ uri, id }) => JSON.stringify((await window.harness.run("fortran", uri, id)).result),
      { uri: URI, id },
    );
  expect(await output("tree")).toContain("MainProgram");
  expect(await output("hlfir")).toContain("hlfir.declare");
  expect(await output("llvm-ir")).toContain("@_QQmain");
  expect(await output("wasm")).toContain("end_function");

  // Hover: the declaration.
  const hover = () => page.evaluate((uri) => window.harness.hover("fortran", uri, 5, 20), URI);
  await expect
    .poll(async () => JSON.stringify(await hover()), { timeout: 60_000 })
    .toMatch(/integer.*squares/);

  // A type error: Flang's message, under the text.
  await page.evaluate(({ uri, text }) => window.harness.editor("fortran", uri, text), {
    uri: "playground:///fortran/wrong.f90",
    text: "program p\n  implicit none\n  integer :: total\n  total = 'one'\nend program p\n",
  });
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
