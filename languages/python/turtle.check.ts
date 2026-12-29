/**
 * Checks what a Python program draws with `turtle` (./turtle_svg.py, docs/plan.md L170): an image where a window would
 * wait, and at the end of a run that drew more; each run, two at once and each session have their own drawing; what a
 * still picture cannot do is said once; the editor and the steps know the module. Run by the `python-turtle` check,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/turtle.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { stepText, traceOf } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: turtle.check.ts <package-dir>");
const pkg = await startPackage(dir, {
  roles: ["outputs", "lsp"],
  variant: 0,
  features: { input: ["Ada"] },
});

let documents = 0;
async function ask(output: string, text: string, session?: string) {
  const context = { files: [], firstLine: 0, codeStart: 0, afterLength: 0 };
  const uri = pkg.open(text, { uri: `playground:///check/turtle${++documents}.py`, context });
  const trigger = output === "run" ? "run" : "demand";
  const shared = session === undefined ? {} : { session };
  return pkg.produce({ output, textDocument: { uri }, trigger, ...shared }, { timeoutMs: 60_000 });
}

/** What a run printed, and the titles of its pictures with the pictures. */
async function run(text: string, session?: string) {
  const { status, items } = await ask("run", text, session);
  const printed = items.map((i) =>
    i.kind === "text/x-ansi" ? (i.data as { text: string }).text : "",
  );
  const pictures = items.filter((i) => i.kind === "image/svg+xml").map((i) => i.data as string);
  const titles = pictures.map((svg) => /<title>(.*)<\/title>/.exec(svg)?.[1]);
  return { status, printed: printed.join(""), titles, pictures };
}

const star = await run(`import turtle
for i in range(36):
    turtle.forward(100)
    turtle.right(170)
turtle.done()
`);
assert.deepEqual(
  [star.status, star.printed, star.titles],
  ["ok", "", ["A turtle's drawing: 36 lines"]],
);
// The turtle is there too, a polygon.
assert.match(star.pictures[0] ?? "", /^<svg [^>]*width="130" height="121".*<polyline .*<polygon /s);

// What a course's programs use, in a window of their size.
const many = await run(`from turtle import *
screen = Screen()
screen.setup(400, 300)
screen.bgcolor("navy")
colormode(255)
tracer(0)
pen = Turtle(visible=False)
pen.color((255, 215, 0), "indigo")
pen.pensize(3)
pen.begin_fill(); pen.circle(50); pen.end_fill()
pen.dot(20, "teal")
pen.write("a < b", align="center", font=("Courier", 12, "bold"))
stamper = Turtle(shape="turtle")
stamper.stamp()
update()
name = textinput("Name", "Who?")
print(name)
exitonclick()
`);
assert.equal(many.printed, "Who? Ada\n");
assert.deepEqual(many.titles, ["A turtle's drawing: 20 lines, 1 dot, a &lt; b"]);
for (const part of [
  'width="400" height="300" viewBox="-200 -150 400 300"',
  'fill="#000080"',
  'fill="#4b0082"',
  'stroke="#ffd700"',
  'stroke-width="20" stroke="#008080"',
  `font-family="'Courier', monospace" font-size="16" font-weight="bold"`,
])
  assert.ok(many.pictures[0]?.includes(part), `${part} is not in ${many.pictures[0]}`);

const DRAWS = (n: number) => `import asyncio, turtle
for _ in range(${n}):
    turtle.forward(9)
    await asyncio.sleep(0.01)
`;
const both = await Promise.all([run(DRAWS(3)), run(DRAWS(5))]);
assert.deepEqual(
  both.map((one) => one.titles),
  [["A turtle's drawing: 3 lines"], ["A turtle's drawing: 5 lines"]],
);

const cells = [];
for (const cell of ["import turtle\nturtle.fd(9)", "print(turtle.pos())", "turtle.fd(9)"])
  cells.push(await run(cell, "notebook"));
assert.deepEqual(
  cells.map((one) => [one.printed, one.titles]),
  [
    ["", ["A turtle's drawing: 1 line"]],
    ["(9.00,0.00)\n", []],
    ["", ["A turtle's drawing: 2 lines"]],
  ],
);

const still = await run(`import turtle
screen = turtle.Screen()
screen.onkey(print, "space")
screen.listen()
screen.ontimer(print, 100)
turtle.onclick(print)
turtle.fd(9)
screen.getcanvas().create_oval(0, 0, 9, 9)
`);
assert.equal(still.status, "error");
assert.equal(still.printed.split("still picture").length, 2, still.printed);
assert.match(still.printed, /the canvas of a turtle has no create_oval in a browser/);
assert.deepEqual(still.titles, ["A turtle's drawing: 1 line"]);

const uri = pkg.open("import turtle\nturtle.Turtle().forward(100)\nturtle.nothing\n", {
  uri: "playground:///check/editor.py",
});
const problems = (await pkg.diagnostics(uri)).map((one) => one.message);
assert.equal(problems.length, 1, problems.join("\n"));
assert.match(problems[0] ?? "", /nothing/);

// The picture stands at the step that shows it.
const { items } = await ask(
  "steps",
  "import turtle\nturtle.fd(9)\nturtle.done()\nx = turtle.xcor()\n",
);
const said = traceOf(items).steps.map(stepText);
assert.deepEqual(
  [said.length, said[0], said[2]],
  [3, "turtle.fd(9)", "x = turtle.xcor() | x: 9.0, new"],
);
assert.match(said[1] ?? "", /^turtle\.done\(\) \| <svg .*1 line</);

await pkg.close();
console.log("ok   what a program draws with turtle");
