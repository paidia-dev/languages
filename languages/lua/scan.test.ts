import { describe, expect, test } from "vitest";
import { blank, cursorAt, declared, declaredAt, inside, tables, wordAt } from "./scan.ts";

describe("comments and strings", () => {
  test("blank keeps offsets and lines, and the quotes", () => {
    const text = 'a = "x y" -- c\nb = [[l1\nl2]] c --[==[ z ]==] d';
    const out = blank(text);
    expect(out).toHaveLength(text.length);
    expect(out.split("\n")).toHaveLength(3);
    expect(out).toContain('a = "   "');
    expect(out).not.toContain("l1");
    expect(out).toContain("c ");
    expect(out.endsWith(" d")).toBe(true);
  });

  test("a position is inside a string or comment, or not", () => {
    const text = 'x = "ab" -- note\ny = 1';
    expect(inside(text, 0)).toBe(false);
    expect(inside(text, 5)).toBe(true);
    expect(inside(text, 8)).toBe(false);
    expect(inside(text, 12)).toBe(true);
    expect(inside(text, text.indexOf("\n"))).toBe(true);
    expect(inside(text, text.length)).toBe(false);
    expect(inside("s = 'open", 9)).toBe(true);
    expect(inside("--[[ a\nb ]] c", 10)).toBe(true);
    expect(inside("--[[ a\nb ]] c", 13)).toBe(false);
  });
});

describe("the cursor", () => {
  test("a prefix, a qualifier and a method call", () => {
    expect(cursorAt("pri", 3)).toEqual({ prefix: "pri", start: 0, method: false });
    expect(cursorAt("string.re", 9)).toEqual({
      prefix: "re",
      start: 7,
      qualifier: "string",
      method: false,
    });
    expect(cursorAt('("x"):up', 8)).toEqual({
      prefix: "up",
      start: 6,
      qualifier: "",
      method: true,
    });
    expect(cursorAt("s:up", 4)).toEqual({ prefix: "up", start: 2, qualifier: "s", method: true });
    const qualifier = (text: string) => cursorAt(text, text.length)?.qualifier;
    expect(qualifier("a = M.util.go")).toBe("M.util");
    expect(qualifier("_G.string.")).toBe("string");
    expect(qualifier("a..s:up")).toBe("s");
    for (const text of ["t[1].x.", "f().x.", "f().", "a:b."]) expect(qualifier(text)).toBe("");
  });

  test("none in a comment, a string, a number or a concatenation", () => {
    expect(cursorAt("-- pri", 6)).toBeUndefined();
    expect(cursorAt('x = "pri', 8)).toBeUndefined();
    expect(cursorAt("x = 12", 6)).toBeUndefined();
    expect(cursorAt("a..b", 4)).toEqual({ prefix: "b", start: 3, method: false });
  });

  test("the word under the pointer, with its qualifier", () => {
    expect(wordAt("x = string.rep(a)", 12)).toEqual({
      word: "rep",
      start: 11,
      end: 14,
      qualifier: "string",
    });
    expect(wordAt("print(x)", 2)).toEqual({ word: "print", start: 0, end: 5 });
    expect(wordAt("-- print", 5)).toBeUndefined();
    expect(wordAt("x = 1", 4)).toBeUndefined();
  });
});

describe("declared names", () => {
  const found = declared(
    [
      "local a, b <const> = 1, 2",
      "local function greet(name, ...)",
      "  return name",
      "end",
      "function Account:deposit(n) end",
      "total = 0",
      "for i, v in ipairs(t) do end",
      "for j = 1, 3 do end",
      "local f = function(p) end",
      "global <const> limit = 10",
      '-- local hidden = 1\nlocal s = "local also = 2"',
    ].join("\n"),
  );
  const by = (name: string) => found.find((d) => d.name === name);

  test("locals, functions with their signatures, parameters, loop variables and globals", () => {
    expect(by("a")?.kind).toBe("variable");
    expect(by("b")?.kind).toBe("variable");
    expect(by("greet")).toMatchObject({
      kind: "function",
      signature: "function greet(name, ...)",
      line: 1,
    });
    expect(by("name")?.kind).toBe("parameter");
    expect(by("self")?.kind).toBe("parameter");
    expect(by("n")?.kind).toBe("parameter");
    expect(by("total")).toMatchObject({ kind: "variable", line: 5 });
    expect(by("i")?.kind).toBe("variable");
    expect(by("v")?.kind).toBe("variable");
    expect(by("j")?.kind).toBe("variable");
    expect(by("f")).toMatchObject({ kind: "function", signature: "function f(p)" });
    expect(by("limit")?.kind).toBe("variable");
  });

  test("a method is not a name of its own; a comment or string declares nothing", () => {
    expect(by("deposit")).toBeUndefined();
    expect(by("hidden")).toBeUndefined();
    expect(by("also")).toBeUndefined();
    expect(by("const")).toBeUndefined();
  });
});

test("a use has the declaration of the nearest block around it, and none outside", () => {
  /** The line, from 1, of what declares the name before the `^`. */
  const line = (marked: string) => {
    const offset = marked.indexOf("^");
    const name = /\w+$/.exec(marked.slice(0, offset))?.[0] ?? "";
    const found = declaredAt(marked.replace("^", ""), name, offset);
    return found && found.line + 1;
  };
  const f = "local function f(count)\n  return 1\nend\n";
  expect(line(`${f}print(count^)`)).toBeUndefined();
  expect(line(`${f}print(f^)`)).toBe(1);
  expect(line(`count = 0\n${f}print(count^)`)).toBe(1);
  expect(line("local n = 1\nlocal function f(n)\n  if n then\n    return n^\n  end\nend")).toBe(2);
  expect(line("local n = 1\nlocal function f(n) if n then return 1 end end\nprint(n^)")).toBe(1);
  expect(line("for i = 1, 2 do\n  print(i^)\nend")).toBe(1);
  expect(line("for i = 1, 2 do\n  print(i)\nend\nprint(i^)")).toBeUndefined();
  expect(line("if a then\n  local x = 1\nelse\n  print(x^)\nend")).toBeUndefined();
  expect(line("repeat\n  local x = f()\nuntil x^")).toBe(2);
  expect(line("local x = 1\nlocal x = x^ + 1")).toBeUndefined();
  expect(line("x = 1\nx = 2\nprint(x^)")).toBeUndefined();
});

describe("the fields of the text's tables", () => {
  const text = [
    "local Dog = setmetatable({ name = 'Rex', legs = 2 + 2, [1] = 0; speak = function(self, n)",
    "  local x = { inner = 1 }; y = 2",
    "end, home = { street = 'x', number = 1 } }, {})",
    "Dog.age = 3",
    "Dog.run = function (far) return far == 1 end",
    "function Dog.wag() end",
    "function Dog:bark(times)",
    "  self.barked = times",
    "  self.",
    "end",
    "local a = Dog.name == 'x' -- Dog.no = 1",
  ].join("\n");
  const found = tables(text);
  const names = (name: string, at = 0) => found.fields(name, at)?.map((f) => f.name);

  test("a constructor, a function and an assignment each give one", () => {
    const fields = ["name", "legs", "speak", "home", "age", "run", "barked", "wag", "bark"];
    expect(names("Dog")).toEqual(fields);
    expect(names("home")).toBeUndefined();
    expect(names("Dog.home")).toEqual(["street", "number"]);
    expect(names("x")).toEqual(["inner"]);
    expect(names("a")).toBeUndefined();
  });

  test("a function has its signature and its line", () => {
    const of = (name: string) => found.fields("Dog", 0)?.find((f) => f.name === name);
    expect(of("bark")).toEqual({ name: "bark", signature: "function Dog:bark(times)", line: 6 });
    expect(of("run")).toEqual({ name: "run", signature: "function Dog.run(far)", line: 4 });
    expect(of("speak")?.signature).toBe("function Dog.speak(self, n)");
    expect(of("legs")).toEqual({ name: "legs", line: 0 });
    expect(found.methods.map((f) => f.name)).toEqual(["bark"]);
  });

  test("`self` is the table whose function it is in", () => {
    expect(names("self", text.indexOf("self.\n"))).toContain("barked");
    expect(names("self", 0)).toBeUndefined();
  });

  test("a metatable gives the fields of the table that it names", () => {
    const text = [
      "local Dog = {}",
      "function Dog:new(o) o = o or {}; setmetatable(o, self); self.__index = self; return o end",
      "function Dog:bark() end",
      "local Puppy = setmetatable({}, { __index = Dog })",
      "Puppy.__index = Puppy",
      "function Puppy:play() end",
      "local p = setmetatable({ age = 1 }, Puppy)",
      "local Cat = {}; setmetatable(Cat, { __index = function(t, k) end })",
      "local plain = setmetatable({}, { __tostring = function() return '' end })",
      "local far = setmetatable({}, require('far').meta)",
      "local ring = {}; ring.__index = ring; setmetatable(ring, ring)",
      "local M = { util = {} }",
      "function M.util.go() end",
    ].join("\n");
    const names = (name: string) =>
      tables(text)
        .fields(name, text.length)
        ?.map((f) => f.name);
    expect(names("Dog")).toEqual(["__index", "new", "bark"]);
    expect(names("Puppy")).toEqual(["__index", "play", "new", "bark"]);
    expect(names("p")).toEqual(["age", "__index", "play", "new", "bark"]);
    expect(names("o")).toEqual(["__index", "new", "bark"]);
    expect(names("Cat")).toEqual(["new", "bark", "play"]);
    expect(names("far")).toEqual(["new", "bark", "play"]);
    expect(names("plain")).toEqual([]);
    expect(names("ring")).toEqual(["__index"]);
    expect(names("M")).toEqual(["util"]);
    expect(names("M.util")).toEqual(["go"]);
  });
});
