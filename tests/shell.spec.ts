import type { Item } from "@paidia/protocol";
import { expect, openHarness, test } from "./fixture.ts";
import { hasPackage } from "./sites.ts";

const URI = "playground:///shell/main.sh";
const PROGRAM = [
  "# Three names, sorted.",
  'greet() { echo "hello, $1"; }',
  "printf '%s\\n' Grace Ada Alan | sort > names.txt",
  'while read -r name; do greet "$name"; done < names.txt',
  "",
].join("\n");

/** What the script wrote. */
const texts = (items: Item[]) =>
  items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");

test.skip(
  !hasPackage("shell"),
  "the Shell package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Shell runs a script, reaches no network, and shows ShellCheck's error", async ({ page }) => {
  test.setTimeout(180_000);
  await openHarness(page);
  await page.evaluate(() => window.harness.load("shell"));

  await page.evaluate(({ uri, text }) => window.harness.editor("shell", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-shell");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  // The output arrives in chunks of the run's choosing: compare the text, not the chunks.
  const ran = async () => {
    const { streamed = [] } = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as {
      streamed?: Item[];
    };
    return texts(streamed);
  };
  await expect.poll(ran, { timeout: 60_000 }).toBe("hello, Ada\nhello, Alan\nhello, Grace\n");

  /** What a script writes, its status and its other items, as text. */
  const run = async (name: string, text: string) => {
    const { items, status } = await page.evaluate(
      async ({ uri, text }) => {
        window.harness.open("shell", uri, text);
        const { streamed, result } = await window.harness.run("shell", uri);
        return { status: result.status, items: [...streamed, ...(result.items ?? [])] };
      },
      { uri: `playground:///shell/${name}.sh`, text },
    );
    return {
      status,
      text: texts(items),
      others: JSON.stringify(items.filter((i) => i.kind !== "text/x-ansi")),
    };
  };

  // The files a script leaves are shown, and none is there at the next run.
  const files = await run("files", "ls; mkdir d; echo kept > d/note.txt\n");
  expect([files.status, files.text]).toEqual(["ok", ""]);
  expect(files.others).toContain("note.txt (5 bytes)");
  expect((await run("files", "ls; mkdir d; echo kept > d/note.txt\n")).text).toBe("");

  // The browser's stack bounds the calls; the run says so, and the next one is whole.
  expect(
    (await run("deep", "f() { (($1 == 0)) && echo end || f $(($1 - 1)); }; f 60\n")).text,
  ).toBe("end\n");
  expect((await run("endless", "f() { f; }; f\n")).text).toBe("main.sh: calls nested too deep\n");
  expect((await run("next", "echo $((1 + 1))\n")).text).toBe("2\n");

  // Nothing reaches a network.
  expect((await run("network", "command -v curl wget; curl example.org\n")).text).toContain(
    "curl: command not found",
  );

  // A script that does not parse: ShellCheck's error, under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("if true; then");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });
});
