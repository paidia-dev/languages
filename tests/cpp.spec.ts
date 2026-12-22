import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///cpp/main.cpp";
const PROGRAM = [
  "#include <iostream>",
  "#include <vector>",
  "",
  "int main() {",
  "  std::vector<int> sides{3, 4, 5};",
  '  for (int s : sides) std::cout << s << " squared is " << s * s << "\\n";',
  "}",
  "",
].join("\n");

test.skip(!hasPackage("cpp"), "the C++ package is not in the e2e directory (PLAYGROUND_PACKAGES)");

test("C++ runs a program, its exceptions and checks, and shows an error as it is typed", async ({
  page,
}) => {
  test.setTimeout(300_000);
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
  await page.evaluate(() => window.harness.load("cpp"));
  await page.evaluate(({ uri, text }) => window.harness.editor("cpp", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-cpp");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: compiled, linked, and run.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /5 squared is 25/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An exception caught, then a vector's bounds, which libc++ checks.
  const bounds = await page.evaluate(async () => {
    const uri = "playground:///cpp/bounds.cpp";
    const text = [
      "#include <iostream>",
      "#include <vector>",
      "int main() {",
      "  std::vector v{1, 2, 3};",
      "  try {",
      "    v.at(3);",
      "  } catch (const std::exception &e) {",
      '    std::cout << "caught " << e.what();',
      "  }",
      "  return v[3];",
      "}",
      "",
    ].join("\n");
    window.harness.open("cpp", uri, text);
    const { streamed, result } = await window.harness.run("cpp", uri);
    return { status: result.status, text: JSON.stringify([streamed, result.items]) };
  });
  expect(bounds.status).toBe("error");
  expect(bounds.text).toContain("caught vector");
  expect(bounds.text).toContain("vector[] index out of bounds");

  // A template without its base case, which clang follows until its limit, or until the browser's
  // stack is full.
  const endless = await page.evaluate(async () => {
    const uri = "playground:///cpp/fact.cpp";
    const text = [
      "template <int N> struct Fact {",
      "  static constexpr int v = N * Fact<N - 1>::v;",
      "};",
      "int main() { return Fact<5>::v; }",
      "",
    ].join("\n");
    window.harness.open("cpp", uri, text);
    const { streamed, result } = await window.harness.run("cpp", uri);
    return { status: result.status, text: JSON.stringify([streamed, result.items]) };
  });
  expect(endless.status).toBe("error");
  expect(endless.text).toMatch(
    /recursive template instantiation (?:exceeded maximum depth of 256|is nested too deeply for clang)/,
  );

  await expectLongPrint(
    page,
    "cpp",
    "playground:///cpp/long.cpp",
    `#include <iostream>\n#include <string>\nint main() { std::cout << std::string(${LONG}, 'x'); }\n`,
  );

  // The WebAssembly, on demand: the reader's function, the library's counted.
  const wasm = await page.evaluate(async (uri) => {
    const { result } = await window.harness.run("cpp", uri, "wasm");
    return { status: result.status, text: JSON.stringify(result.items) };
  }, URI);
  expect(wasm.status).toBe("ok");
  expect(wasm.text).toMatch(/end_function.*of the library not shown/);

  // Hover: the type of a variable.
  const hover = await page.evaluate((uri) => window.harness.hover("cpp", uri, 5, 17), URI);
  expect(JSON.stringify(hover)).toContain("std::vector<int> sides");

  // Completion, then an error under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("int second() { return std::ma");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("max", {
    timeout: 60_000,
  });
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
