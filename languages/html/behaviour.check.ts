/**
 * Checks of the two built packages that the conformance kit does not make, under Node.js in the world
 * the sandbox frame gives a worker: the pages that come out, the editor's other requests, no mistake
 * in an example, many pages in a row, and what may not be in a worker. Run by the `html-behaviour`
 * check:
 *
 *   node --expose-gc languages/html/behaviour.check.ts <html's package-dir> <css's package-dir>
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { hoverText, startPackage } from "@paidia/core/conformance";

const [htmlDir, cssDir] = process.argv.slice(2);
if (!htmlDir || !cssDir)
  throw new Error(
    "usage: node --expose-gc behaviour.check.ts <html's package-dir> <css's package-dir>",
  );

if (!globalThis.gc) throw new Error("the memory of many pages is measured with --expose-gc");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${JSON.stringify(got)}, wanted ${want instanceof RegExp ? want : JSON.stringify(want)}`,
    );
  }
}

type Package = Awaited<ReturnType<typeof startPackage>>;
interface File {
  name: string;
  text: string;
}
interface Around {
  files?: File[];
  before?: string;
  after?: string;
}
let documents = 0;

/** Opens a text with what is around it, as a page does. */
function open(pkg: Package, own: string, { files = [], before = "", after = "" }: Around = {}) {
  const text = `${before}${own}${after}`;
  const firstLine = before.split("\n").length - 1;
  const uri = pkg.open(text, {
    uri: `playground:///check/${documents++}`,
    context: { files, firstLine, codeStart: before.length, afterLength: after.length },
  });
  return { uri, text, firstLine };
}

async function produce(pkg: Package, output: string, own: string, around: Around = {}) {
  const { uri } = open(pkg, own, around);
  const { status, items } = await pkg.produce({
    output,
    textDocument: { uri },
    trigger: output === "tree" ? "demand" : "run",
  });
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return { status, kinds: items.map((i) => i.kind), data: items.map((i) => i.data) };
}

/** A page of `n` lines. */
const long = (n: number) =>
  `${"<section><h2>Title</h2><p class='a'>Some text</p></section>\n".repeat(n)}<style>.a { color: red }</style>`;

const html = await startPackage(htmlDir);
const css = await startPackage(cssDir);
try {
  const sheet = { name: "style.css", text: "p { color: teal }" };
  expect(
    "a page is the text, with the stylesheet beside it",
    await produce(html, "page", '<link rel="stylesheet" href="style.css">\n<p>One', {
      files: [sheet],
    }),
    { status: "ok", kinds: ["text/html"], data: ["<style>p { color: teal }</style>\n<p>One"] },
  );
  expect("an empty text is an empty page", (await produce(html, "page", "")).data, [""]);
  expect(
    "a page around the reader's part is drawn with it",
    (await produce(html, "page", "<b>x</b>", { before: "<main>\n", after: "\n</main>" })).data,
    ["<main>\n<b>x</b>\n</main>"],
  );
  expect(
    "rules take the place of the stylesheet that the markup names",
    (
      await produce(css, "page", "p { top: 0 }", {
        files: [{ name: "index.html", text: '<link rel="stylesheet" href="own.css"><p>One' }],
      })
    ).data,
    ["<style>p { top: 0 }</style><p>One"],
  );
  expect(
    "rules alone get a page to style",
    (await produce(css, "page", "p { top: 0 }")).data[0],
    /<style>p \{ top: 0 \}<\/style>.*<h1>A heading<\/h1>/s,
  );
  const tree = await produce(html, "tree", "<p>One</p>", {
    before: "<main>\n<h1>T</h1>\n",
    after: "\n</main>",
  });
  expect(
    "the tree shows the reader's part and what it stands in",
    JSON.stringify(tree.data),
    /^\[\{"label":"<html>, added by the browser","kind":"added","children":\[\{"label":"<body>, added.*"label":"<main>","children":\[\{"label":"<p>","range":\{"start":\{"line":2,"character":0\}/,
  );
  expect("and nothing else of it", JSON.stringify(tree.data).includes("<h1>"), false);

  for (const pkg of [html, css])
    for (const example of pkg.manifest.examples) {
      const at = (path: string) =>
        readFileSync(join(pkg === html ? htmlDir : cssDir, path), "utf8");
      const files = (example.files ?? []).map(({ path, source }) => ({
        name: path,
        text: at(source),
      }));
      const { uri } = open(pkg, at(example.path), { files });
      const found = (await pkg.diagnostics(uri)) as { message: string }[];
      expect(
        `no mistake in the example ${example.name} (${pkg.manifest.name})`,
        found.map((d) => d.message),
        [],
      );
      for (const { name, text } of files) {
        const page = open(html, text, { files: [{ name: "style.css", text: "" }] });
        expect(
          `nor in its ${name}`,
          ((await html.diagnostics(page.uri)) as { message: string }[]).map((d) => d.message),
          [],
        );
      }
    }

  const ask = async (pkg: Package, text: string, method: string, params: object, around?: Around) =>
    pkg.request(`textDocument/${method}`, {
      textDocument: { uri: open(pkg, text, around).uri },
      ...params,
    });
  const at = (line: number, character: number) => ({ position: { line, character } });
  type Edits = { changes?: Record<string, unknown[]>; edit?: { changes?: object } };
  const labels = (list: unknown) =>
    ((list as { items?: { label: string }[] }).items ?? (list as { label: string }[])).map(
      (item) => item.label,
    );

  expect(
    "a tag's end is offered in it",
    labels(await ask(html, "<main></", "completion", at(0, 8))),
    ["/main"],
  );
  expect(
    "an attribute is put in with a place for its value, and none runs a script",
    (
      (await ask(html, "<p >", "completion", at(0, 3))) as {
        label: string;
        textEdit: { newText: string };
      }[]
    )
      .filter(({ label }) => /^(class|onclick)$/.test(label))
      .map(({ textEdit }) => textEdit.newText),
    ['class="$1"'],
  );
  expect(
    "the classes of the stylesheet are offered",
    labels(
      await ask(
        html,
        '<link rel="stylesheet" href="style.css"><p class="wide no">',
        "completion",
        at(0, 57),
        { files: [{ name: "style.css", text: ".note { top: 0 } p.more:hover { width: .5em }" }] },
      ),
    ),
    ["note", "more"],
  );
  expect(
    "the markup's classes are offered for a rule",
    labels(
      await ask(css, "p { color: red }\n.ca", "completion", at(1, 3), {
        files: [{ name: "index.html", text: '<p class="card" id="a">' }],
      }),
    ).filter((label) => /^[.#]/.test(label)),
    [".card"],
  );
  expect(
    "both tags of a pair are renamed",
    Object.values(
      ((await ask(html, "<i>x</i>", "rename", { ...at(0, 1), newName: "em" })) as Edits).changes ??
        {},
    )[0]?.length,
    2,
  );
  expect(
    "a misspelt property has a fix",
    (
      (await ask(css, "p { colr: red }", "codeAction", {
        range: { start: { line: 0, character: 4 }, end: { line: 0, character: 8 } },
        context: {
          diagnostics: [
            {
              range: { start: { line: 0, character: 4 }, end: { line: 0, character: 8 } },
              message: "",
              code: "unknownProperties",
            },
          ],
        },
      })) as { title: string }[]
    ).map(({ title }) => title)[0],
    /color/,
  );
  const options = { tabSize: 2, insertSpaces: true };
  expect(
    "CSS is laid out",
    ((await ask(css, "p{color:red}", "formatting", { options })) as { newText: string }[])
      .map((edit) => edit.newText)
      .join(""),
    /^p \{\n {2}color: red\n?\}$/,
  );
  const edits = (await ask(
    html,
    "<ul><li>One</li></ul>",
    "formatting",
    { options },
    {
      before: "<main>\n",
      after: "\n</main>",
    },
  )) as { range: { start: { line: number }; end: { line: number } } }[];
  expect(
    "layout keeps to the reader's part",
    edits.length > 0 && edits.every(({ range }) => range.start.line >= 1 && range.end.line <= 1),
    true,
  );
  expect(
    "a link and a form say what they do not do here",
    hoverText(
      ((await ask(html, "<form></form>", "hover", at(0, 2))) as { contents: unknown }).contents,
    ),
    /The page drawn here sends nothing\./,
  );

  // Time, on a page of a length that a reader may write.
  await html.diagnostics(open(html, "<p>One</p>").uri);
  for (const [what, act] of [
    ["the problems", () => html.diagnostics(open(html, long(200)).uri)],
    ["the page", () => produce(html, "page", long(200))],
    ["the tree", () => produce(html, "tree", long(200))],
  ] as const) {
    const began = performance.now();
    await act();
    const took = Math.round(performance.now() - began);
    expect(
      `${what} of ${long(200).length} characters under half a second (${took} ms)`,
      took < 500,
      true,
    );
  }
} finally {
  await html.close();
  await css.close();
}

/**
 * Whether memory is level over 200 texts, one after the other, as a reader makes them by typing.
 * With one worker, so that no text waits for the other to read it. A sound heap grows too, by single
 * steps of up to 130 MB at any moment, and is level between them. One that keeps what it read grows with
 * nearly every ten texts, so what counts is the median of those rises.
 */
async function level(
  role: "lsp" | "outputs",
  text: string,
  act: (pkg: Package, text: string) => Promise<unknown>,
) {
  const pkg = await startPackage(htmlDir as string, { roles: [role] });
  const used: number[] = [];
  for (let i = 1; i <= 200; i++) {
    await act(pkg, `${text}<p>${i}</p>`);
    if (i % 10 > 0) continue;
    // What this side of the check has read is garbage here, and no measure of the worker.
    globalThis.gc?.();
    used.push(Math.round(process.memoryUsage.rss() / 2 ** 20));
  }
  await pkg.close();
  const rises = used.slice(1).map((mb, i) => mb - (used[i] as number));
  const rise = rises.toSorted((a, b) => a - b)[Math.floor(rises.length / 2)] as number;
  expect(
    `${role}: 200 texts of ${Math.round(text.length / 1024)} kB: ${rise} MB more with ten texts, ${used.at(-1)} MB in the end`,
    rise < 8 || used,
    true,
  );
}
// Ten pages that stay take 10 MB and more; a sound heap showed at most 4.
await level("outputs", long(2 ** 20 / 60), (pkg, text) => produce(pkg, "page", text));
await level("lsp", long((100 * 1024) / 60), async (pkg, text) => {
  const { uri } = open(pkg, text);
  await pkg.diagnostics(uri);
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
});

// What may not be in a worker: a description of the services' data (webdata.ts), and code that
// evaluates code, which the policy refuses.
const require = createRequire(import.meta.url);
const workers = [htmlDir, cssDir].flatMap((dir) =>
  ["lsp.js", "page.js"].map((name) => readFileSync(join(dir, name), "utf8")),
);
const texts = new Set<string>();
(function collect(value: unknown) {
  if (typeof value !== "object" || value === null) return;
  if ("description" in value) {
    const { description } = value as { description: string | { value: string } };
    const text = typeof description === "string" ? description : description.value;
    for (const line of text.split("\n")) if (line.length > 40) texts.add(line.slice(0, 40));
  }
  for (const inner of Object.values(value)) collect(inner);
})([
  require("vscode-css-languageservice/lib/umd/data/webCustomData.js").cssData,
  require("vscode-html-languageservice/lib/umd/languageFacts/data/webCustomData.js").htmlData,
]);
expect("the services' data has descriptions", texts.size > 1000, true);
expect(
  "no worker holds one",
  [...texts].filter((text) => workers.some((worker) => worker.includes(text))),
  [],
);
expect(
  "no worker evaluates code",
  workers.filter((worker) => /new Function\b|[^.\w]eval\(/.test(worker)).length,
  0,
);

console.log(failed === 0 ? "every check passed" : `${failed} failed`);
process.exitCode = failed === 0 ? 0 : 1;
