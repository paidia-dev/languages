/**
 * What becomes of a program's scenes (`./films.py`): run by the `python-manim` check, under Node.js in the world the
 * sandbox frame gives a worker. What a film looks like is the browser's (tests/python-manim.spec.ts).
 *
 *   node languages/python-manim/films.check.ts <package-dir>
 */
import { inflateSync } from "node:zlib";
import { startSessions } from "../sessions.ts";
import { traceOf } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: films.check.ts <package-dir>");

const { pkg, run, cells, expect, close } = await startSessions(dir);

interface Film {
  alt: string;
  take: string;
  captions: unknown;
  width: number;
}

/** What a run shows, in order: a film as its words, in brackets, and else the text. */
async function shown(code: string, session?: string) {
  const uri = pkg.open(code);
  const { status, items } = await pkg.produce(
    {
      output: "run",
      textDocument: { uri, text: code, firstLine: 0 },
      trigger: "run",
      ...(session === undefined ? {} : { session }),
    },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const films = items.flatMap(({ kind, data }) =>
    kind.endsWith(".film+json") ? [data as Film] : [],
  );
  const said = items.map(({ data }) => {
    const { alt, text } = data as { alt?: string; text?: string };
    return alt ? `[${alt}]\n` : (text ?? "");
  });
  return { status, said: said.join(""), films };
}

const two = await shown(`from manim import *

class Second(Scene):
    """It says what it shows.

    The rest is for whoever reads the program."""
    def construct(self):
        print("recorded")
        self.add_subcaption("A square", duration=1)
        self.play(Create(Square()))

class First(Second):
    def construct(self):
        self.add(Circle())
        self.wait(65)

class Helper(Scene):
    pass

print("run")
`);
expect(
  "each scene is shown in the program's order, after what the program prints",
  two.status === "ok" &&
    two.said ===
      "run\nrecorded\n[Second, an animation of 1 second: It says what it shows.]\n" +
        "[First, an animation of 1 minute 5 seconds.]\n",
  two.said,
);
const [film] = two.films;
expect(
  "a film holds what was recorded, and its captions",
  inflateSync(Buffer.from(film?.take ?? "", "base64")).length > 100 &&
    JSON.stringify(film?.captions) === '[[0,1,"A square"]]' &&
    film?.width === 1920,
  film,
);

const wrong = await shown(`import manimgx as m

class Fine(m.Scene):
    def construct(self):
        self.wait()

class Wrong(m.Scene):
    def construct(self):
        self.play(m.Create("square"))
`);
expect(
  "an error ends the run after the scenes before it, and tells the reader's lines alone",
  wrong.status === "error" &&
    /^\[Fine, an animation of 1 second\.\]\nTraceback \(most recent call last\):\n {2}File "main.py", line 9, in construct\n.*\n[ ~^]*\n?\w+Error: .*\n$/.test(
      wrong.said,
    ),
  wrong.said,
);

const NONE =
  "The program defines no scene to show: that is a class of `Scene` with a method `construct`.\n";
await cells("a program without a scene says so", [[undefined, "from manim import *\n"]], NONE);
await cells(
  "but not one that has nothing of Manim",
  [[undefined, "import numpy\nprint(1)\n"]],
  "1\n",
);

const long = await shown(`from manim import *

class Endless(Scene):
    def construct(self):
        square = Square()
        while True:
            self.play(Rotate(square))

class Hours(Scene):
    def construct(self):
        self.wait(3600)
`);
expect(
  "a scene without an end, and one of hours, is cut, and a sentence says so",
  long.status === "ok" &&
    long.said ===
      ["Endless", "Hours"]
        .map(
          (name) =>
            `[${name}, an animation of 3 minutes.]\n${name} is cut after 3 minutes: a film is at most that long here.\n`,
        )
        .join(""),
  long.said,
);
const large = await shown(`from manim import *

class Large(Scene):
    def construct(self):
        while True:
            self.add(ImageMobject(np.random.randint(0, 255, (1000, 1000, 3), "uint8")))
            self.wait()
`);
expect(
  "so is one that is too much for a page",
  large.status === "ok" &&
    /^\[Large, .*\]\nLarge is cut after .*: what comes after is more than a page can take\.\n$/.test(
      large.said,
    ),
  large.said,
);

const scene = `from manim import *
side = 2
class Turned(Scene):
    def construct(self):
        for angle in 1, 2:
            self.play(Rotate(Square(side), angle))
`;
const watched = await pkg.produce(
  { output: "steps", textDocument: { uri: pkg.open(scene) }, trigger: "demand" },
  { timeoutMs: 60_000 },
);
const steps = traceOf(watched.items).steps.map(({ title }) => title);
const turn = ["for angle in 1, 2:", "self.play(Rotate(Square(side), angle))"];
expect(
  "the steps go through a scene, and name nothing that is Manim's own",
  JSON.stringify(steps) === JSON.stringify(["side = 2", ...turn, ...turn, turn[0]]),
  steps,
);

const cell = "from manim import *\nclass One(Scene):\n    def construct(self): self.wait()\n";
const first = await shown(cell, "a");
const next = await shown("x = 1\n", "a");
expect(
  "a cell shows the scenes that it defines",
  first.said === "[One, an animation of 1 second.]\n" && next.said === "",
  [first.said, next.said],
);

const waits = (color: string) => `import asyncio
from manim import *
config.background_color = ${color}
Dot.set_default(color=${color})
await asyncio.sleep(0.2)
print(config.background_color == ${color}, Dot().get_color() == ${color})
class S(Scene): construct = lambda self: None
`;
const both = await Promise.all([run("b", waits("RED")), run("c", waits("BLUE"))]);
const fresh = await run(
  undefined,
  "from manim import *\nprint(config.background_color == BLACK, Dot().get_color() == WHITE)\nclass S(Scene): construct = lambda self: None\n",
);
expect(
  "what a program sets up in Manim is its own",
  [...both, fresh].every(({ text }) => text.startsWith("True True\n")),
  [both, fresh],
);

if (!(await close())) process.exitCode = 1;
