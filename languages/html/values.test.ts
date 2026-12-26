import { expect, test } from "vitest";
import { checkEnds } from "./ends.ts";
import { similar } from "./similar.ts";
import { checkValues } from "./values.ts";

const said = (declaration: string) =>
  checkValues(`p { ${declaration} }`).map(({ from, to, message }) => [
    `p { ${declaration} }`.slice(from, to),
    message,
  ]);
const IGNORED = "The browser ignores this declaration";

test("a value that no browser takes is marked where it goes wrong", () => {
  expect(said("color: rde")).toEqual([
    ["rde", `${IGNORED}: color does not take rde. Did you mean red?`],
  ]);
  expect(said("text-align: centre;")).toEqual([
    ["centre", `${IGNORED}: text-align does not take centre. Did you mean center?`],
  ]);
  // `gold` is as near, and fits no border that has its colour.
  expect(said("border: 1px sold red")).toEqual([
    ["sold", `${IGNORED}: border does not take sold here. Did you mean solid?`],
  ]);
  expect(said("text-align: middle")).toEqual([
    ["middle", `${IGNORED}: text-align does not take middle.`],
  ]);
  expect(said("color: #12345")).toHaveLength(1);
  expect(said("margin: 10px, 20px")).toHaveLength(1);
});

test("a number without its unit", () => {
  expect(said("width: 100")).toEqual([["100", `${IGNORED}: 100 needs a unit, such as 100px.`]]);
  expect(said("transform: rotate(3)")).toEqual([
    ["3", `${IGNORED}: 3 needs a unit, such as 3deg.`],
  ]);
  expect(said("transition: all 1")).toEqual([["1", `${IGNORED}: 1 needs a unit, such as 1s.`]]);
  expect(said("z-index: 3; line-height: 1.5; margin: 0; flex: 1")).toEqual([]);
});

test("a space before the unit", () => {
  const message = `${IGNORED}: no space may stand between 10 and px.`;
  for (const value of ["width: 10 px", "padding: 1em 10 px", "border: 10 px solid red"])
    expect(said(value).map(([, m]) => m)).toEqual([message]);
});

test("a sum without its spaces", () => {
  const message = "In a sum + and - need a space on both sides.";
  expect(said("width: calc(100% -10px)")).toEqual([["100% -10px", message]]);
  expect(said("width: calc((1px +2px) * 2)")).toEqual([["1px +2px", message]]);
  expect(said("width: calc(100% - 10px)")).toEqual([]);
  expect(said("margin: 0 -1px")).toEqual([]);
});

test("what browsers take, or css-tree cannot judge, is left alone", () => {
  for (const declaration of [
    "color: oklch(70% 0.1 200 / 50%)",
    "color: rgb(from red r g b / 50%)",
    "color: light-dark(#fff, #000)",
    "color: color-mix(in oklch, red, blue)",
    "width: var(--a)",
    "height: calc-size(auto, size)",
    "width: fit-content",
    "height: 100dvh",
    "font-size: clamp(1rem, 2vw + 1rem, 3rem)",
    "grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr))",
    "grid-template-columns: subgrid",
    "animation: spin 1s linear infinite",
    "transition: transform .2s ease, color 1s !important",
    "display: -webkit-box",
    "text-wrap: balance",
    "shape-outside: circle(50%)",
    "background: linear-gradient(in oklch, red, blue) center / cover no-repeat",
    "container: card / inline-size",
    "corner-shape: squircle",
    "no-such-property: x",
    "--own: anything",
    "color:",
  ])
    expect([declaration, said(declaration)]).toEqual([declaration, []]);
  // Descriptors, and a page's margins.
  expect(checkValues("@font-face { font-weight: 100 900 } @page { size: A4 }")).toEqual([]);
});

test("the values in a nested rule, and behind it", () => {
  const marks = (css: string) => checkValues(css).map(({ from, to }) => css.slice(from, to));
  for (const selector of [".w", "p", "> p", "#p", "[a]", "a:hover", "& .w", "/* { */ b"])
    expect([selector, marks(`.z{ ${selector}{ display:flx } }`)]).toEqual([selector, ["flx"]]);
  expect(marks(".z{ color:red; .w{ width:10 } height:5 }")).toEqual(["10", "5"]);
  expect(marks(".z{ @media print{ p{ width:10 } height:5 } }")).toEqual(["10", "5"]);
  // No rules, though they have braces.
  expect(marks(".z{ --own: { width:10 }; width: --f({1, 2}); height:5 }")).toEqual(["5"]);
});

test("the end of a rule", () => {
  const marks = (css: string) => checkEnds(css).map(({ from, to }) => css.slice(from, to));
  expect(marks(".a { color: red };\n.b { color: blue }")).toEqual([";"]);
  expect(marks("p { color: red;\nb { top: 0 }")).toEqual(["p {"]);
  // Of the blocks of rules, not in a rule, where every browser passes over it.
  expect(marks("@media (x) { p { top: 0 }; b { top: 0 } }")).toEqual([";"]);
  expect(marks("p { @media (x) { & { top: 0 }; b { top: 0 } } }")).toEqual([]);
  expect(marks('/* { */ p::before { content: "};{" }')).toEqual([]);
});

test("the name that was meant", () => {
  expect(similar("clas", ["id", "class", "title"])).toBe("class");
  expect(similar("herf", ["href", "rel"])).toBe("href");
  expect(similar("widht", ["height", "width"])).toBe("width");
  expect(similar("foo", ["for", "form"])).toBe("for");
  expect(similar("xy", ["x", "y"])).toBeUndefined();
  expect(similar("whatever", ["class"])).toBeUndefined();
});
