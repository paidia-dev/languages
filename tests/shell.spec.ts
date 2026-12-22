import { applyItems } from "@paidia/core/items";
import type { Item } from "@paidia/protocol";
import { expect, test } from "@playwright/test";
import { openPage } from "@paidia/core/testing";
import { expectLongPrint, LONG } from "./long-print.ts";
import { FULL, hasPackage } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///shell/main.sh";
const PROGRAM = [
  "# Three names, sorted.",
  'greet() { echo "hello, $1"; }',
  "printf '%s\\n' Grace Ada Alan | sort > names.txt",
  'while read -r name; do greet "$name"; done < names.txt',
  "",
].join("\n");

/** What the script wrote, as the page shows it: an item sent again takes its own place. */
const texts = (items: Item[]) =>
  applyItems([], items)
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { text: string }).text)
    .join("");

test.skip(
  !hasPackage("shell"),
  "the Shell package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Shell runs a script, answers hover and completion, and shows ShellCheck's findings", async ({
  page,
}) => {
  test.setTimeout(180_000);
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
  const run = async (name: string, text: string, output?: string) => {
    const { items, status } = await page.evaluate(
      async ({ uri, text, output }) => {
        window.harness.open("shell", uri, text);
        const { streamed, result } = await window.harness.run("shell", uri, output);
        return { status: result.status, items: [...streamed, ...(result.items ?? [])] };
      },
      { uri: `playground:///shell/${name}.sh`, text, output },
    );
    return {
      status,
      text: texts(items),
      others: JSON.stringify(items.filter((i) => i.kind !== "text/x-ansi")),
    };
  };

  // A script that fails: both streams in order, the status, and the line in the editor.
  const failed = await run("fail", "echo before\nnope >&1\necho after >&2\nexit 4\n");
  expect(failed.status).toBe("error");
  expect(failed.text).toBe(
    "before\nmain.sh: line 2: nope: command not found\nafter\nThe script exited with status 4.\n",
  );
  expect(failed.others).toContain("application/vnd.playground.diagnostics+json");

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

  // ShellCheck's findings, as an output of their own.
  const checked = await run("check", "echo $1\n", "check");
  expect(checked.others).toContain("SC2086");

  await expectLongPrint(
    page,
    "shell",
    "playground:///shell/long.sh",
    // 17 `x`, doubled 20 times.
    `x=${"x".repeat(LONG / 2 ** 20)}; for ((i = 0; i < 20; i++)); do x=$x$x; done; echo "$x"\n`,
  );

  // Hover: the usage of `sort`, from its own help.
  const hover = await page.evaluate((uri) => window.harness.hover("shell", uri, 2, 33), URI);
  expect(JSON.stringify(hover)).toContain("sort [OPTION]");

  // Completion: the script's own function.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("gre");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("greet", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  // Enter by itself: WebKit can drop the text of an insert that starts with a line break.
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("if true; then");

  // A script that does not parse: ShellCheck's error, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
