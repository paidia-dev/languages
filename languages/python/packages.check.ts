/**
 * Checks a Python package built with packages (`engines.python pkgs { packages = [ … ]; }`,
 * docs/plan.md L28): numpy, Pillow and matplotlib install when a program imports them, from the
 * package's own wheels; a figure matplotlib shows is an SVG image; ty knows the packages; a
 * package the site did not choose is an import error; a file with the name of a module that the packages use
 * stays the program's. Run by the `python-packages` check, under
 * Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/packages.check.ts <package-dir>
 */
import type { Item } from "@paidia/protocol";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: packages.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs", "lsp"], variant: 0 });

let failed = 0;
let documents = 0;
function expect(name: string, ok: boolean, got: unknown) {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got).slice(0, 2000)}`);
  }
}

/** A run of `text`, in a session or without one: its status, what it printed and its items. */
async function run(text: string, session?: string, files: { name: string; text: string }[] = []) {
  const context = { files, firstLine: 0, codeStart: 0, afterLength: 0 };
  const uri = pkg.open(text, { uri: `playground:///check/main${++documents}.py`, context });
  const result = await pkg.produce(
    {
      output: "run",
      textDocument: { uri },
      trigger: "run",
      ...(session === undefined ? {} : { session }),
    },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i: Item) => i.kind === "text/x-ansi")
    .map((i: Item) => (i.data as { text: string }).text)
    .join("");
  return { status: result.status, printed, items: result.items };
}

// Files with the names of modules that numpy and matplotlib use (docs/plan.md L91), before any program
// has loaded the two: they are the program's own, and neither the packages nor the next program meet them.
const generators = `import numpy as np
def draw():
    return np.random.default_rng().integers(0, 1 << 60)
print(draw() != draw())
`;
const PLOT = "import matplotlib.pyplot as plt\nplt.plot([1])\nprint('ok')\n";
const fixed = "class SystemRandom:\n    def getrandbits(self, n):\n        return 5\n";
const own = await run(
  `import random, statistics\n${generators}print(random.SystemRandom().getrandbits(1))\n`,
  undefined,
  [{ name: "random.py", text: `${fixed}Random = SystemRandom\n` }],
);
const plain = await run(
  `${generators}import random, statistics\nprint(statistics.mean([random.randint(1, 1)]))\n`,
);
expect(
  "a program's random.py is its own, and np.random has Python's, in the next program too",
  own.printed === "True\n5\n" && plain.printed === "True\n1\n",
  [own.printed, plain.printed],
);
const logging = [{ name: "logging.py", text: "x = 1\n" }];
const drawn = await run(`import logging\n${PLOT}print(logging.x)\n`, undefined, logging);
const after = await run(`${PLOT}import logging\nprint(logging.INFO)\n`);
expect(
  "matplotlib works beside a logging.py, and in the next program",
  drawn.printed === "ok\n1\n" && after.printed === "ok\n20\n",
  [drawn.printed, after.printed],
);

const numpy = await run("import numpy as np\nprint(np.arange(6).reshape(2, 3).sum(axis=0))\n");
expect("numpy installs on import and computes", numpy.printed === "[3 5 7]\n", numpy);

const again = await run("import numpy as np\nprint(np.__version__ == np.version.version)\n");
expect("a second run imports numpy again", again.printed === "True\n", again);

const pillow = await run(
  [
    "from PIL import Image, ImageDraw",
    'image = Image.new("RGB", (4, 2), "white")',
    "ImageDraw.Draw(image).point((1, 1), fill=(255, 0, 0))",
    "print(image.size, image.getpixel((1, 1)))",
    "",
  ].join("\n"),
);
expect("Pillow draws an image", pillow.printed === "(4, 2) (255, 0, 0)\n", pillow);

const figure = await run(
  [
    "import matplotlib.pyplot as plt",
    'print("before")',
    "plt.plot([1, 2, 3], [1, 4, 9])",
    'plt.title("squares")',
    "plt.show()",
    'print("after")',
    "",
  ].join("\n"),
);
// The kinds in order, a run of text items as one.
const kinds = figure.items
  .map((i: Item) => i.kind)
  .filter((kind: string, n: number, all: string[]) => kind !== all[n - 1]);
const svg = figure.items.find((i: Item) => i.kind === "image/svg+xml")?.data;
expect(
  "plt.show() is an SVG image between what the program printed before and after",
  figure.status === "ok" &&
    JSON.stringify(kinds) === JSON.stringify(["text/x-ansi", "image/svg+xml", "text/x-ansi"]) &&
    typeof svg === "string" &&
    svg.includes("<svg") &&
    figure.printed === "before\nafter\n",
  { status: figure.status, kinds, printed: figure.printed },
);

await run(
  'import matplotlib.pyplot as plt\nplt.style.use("dark_background")\nplt.rcParams["lines.linewidth"] = 7\nplt.plot([1, 2])\n',
);
const next = await run(
  'import matplotlib.pyplot as plt\nprint(len(plt.get_fignums()), plt.rcParams["lines.linewidth"], plt.rcParams["axes.facecolor"])\n',
);
expect(
  "the last run's unshown figure and its settings are gone",
  next.printed === "0 1.5 white\n",
  next,
);

// Two programs under way at once: each shows its own figure, drawn with its own settings.
const plots = (width: number, points: string) =>
  [
    "import asyncio, matplotlib.pyplot as plt",
    `plt.rcParams["lines.linewidth"] = ${width}`,
    `plt.title("${points}")`,
    "for _ in range(3): await asyncio.sleep(0.05)",
    `print(plt.get_fignums(), plt.rcParams["lines.linewidth"], plt.gca().get_title())`,
    "plt.show()",
    "",
  ].join("\n");
const beside = await Promise.all([run(plots(3, "a")), run(plots(5, "b"))]);
expect(
  "two programs at once have each their own figure and settings",
  beside[0]?.printed === "[1] 3.0 a\n" &&
    beside[1]?.printed === "[1] 5.0 b\n" &&
    beside.every(({ items }) => items.filter((i) => i.kind === "image/svg+xml").length === 1),
  beside.map(({ printed }) => printed),
);

// In a session (L66) the imports and the settings stay, and a cell shows its figures at its end.
await run(
  'import numpy as np, matplotlib.pyplot as plt\nplt.rcParams["lines.linewidth"] = 7\n',
  "a",
);
const plotted = await run("plt.plot(np.arange(3));\n", "a");
const value = await run("fig = plt.figure()\nfig\n", "a");
const settings = await run('print(plt.get_fignums(), plt.rcParams["lines.linewidth"])\n', "a");
const outside = await run(
  'import matplotlib.pyplot as plt\nprint(plt.get_fignums(), plt.rcParams["lines.linewidth"])\n',
);
const images = (items: Item[]) => items.filter((i) => i.kind === "image/svg+xml").length;
expect(
  "a session keeps numpy, matplotlib and its settings, and shows each cell's figures once",
  images(plotted.items) === 1 &&
    plotted.printed === "" &&
    images(value.items) === 1 &&
    value.printed === "" &&
    settings.printed === "[] 7.0\n" &&
    outside.printed === "[] 1.5\n",
  [plotted.printed, value.printed, settings.printed, outside.printed, plotted.items.length],
);

const THERE = "This playground has numpy, PIL, matplotlib, besides the standard library.";
const absent = await run("import scipy.stats\n");
expect(
  "a package the site did not choose is a ModuleNotFoundError, which names those that are there",
  absent.status === "error" &&
    absent.printed.endsWith(`\nModuleNotFoundError: No module named 'scipy'\n${THERE}\n`) &&
    !absent.printed.includes("Loading"),
  absent,
);

// ty sees the packages: no unresolved import, and their types.
const typed = "import numpy as np\nimport matplotlib.pyplot as plt\nx = np.zeros(3)\nplt.plot(x)\n";
const uri = pkg.open(typed, { uri: "playground:///check/typed.py" });
const diagnostics = (await pkg.diagnostics(uri)) as { code?: string; message: string }[];
expect(
  "ty resolves numpy and matplotlib",
  !diagnostics.some((d) => d.code === "unresolved-import"),
  diagnostics,
);
const missing = await pkg.diagnostics(
  pkg.open("import scipy.stats, numpy.none\nfrom os import none\n"),
);
expect(
  "ty says it too, of a library and not of a module in one that is there",
  JSON.stringify(missing.map(({ message }) => message)) ===
    JSON.stringify([
      `Cannot resolve imported module \`scipy.stats\`\n${THERE}`,
      "Cannot resolve imported module `numpy.none`",
      "Module `os` has no member `none`",
    ]),
  missing,
);
const hover = JSON.stringify(
  await pkg.request("textDocument/hover", {
    textDocument: { uri },
    position: { line: 2, character: 0 },
  }),
);
expect("ty gives a numpy array's type", hover.includes("ndarray"), hover);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
