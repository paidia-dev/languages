import { expect, test } from "vitest";
import { short } from "./khronos.ts";
import { diagnosticsOf } from "./messages.ts";
import { NO_MAIN, shaderOf, titleOf } from "./program.ts";

const HEAD = "void mainImage(out vec4 fragColor, in vec2 fragCoord) {";

test("a program with mainImage is made whole, and its lines are found again", () => {
  const text = `${HEAD}\n  fragColor = vec4(sin(iTime), iMouse.xy, 1.0);\n}`;
  const { shader, faults } = shaderOf(text);
  expect(faults).toEqual([]);
  expect(shader).toMatchObject({ version: "300 es", image: 0, pointer: true });
  const lines = shader.source.split("\n");
  expect(lines[0]).toBe("#version 300 es");
  expect(lines[shader.added]).toBe(HEAD);
  // Only what it reads is declared for it.
  expect(shader.source).toContain("uniform float iTime; uniform vec4 iMouse;");
  expect(shader.source).not.toContain("iResolution");
  expect(shader.source).toContain("void main() {");
});

test("a whole shader keeps its own main, uniforms and version", () => {
  const old = shaderOf(
    "#extension GL_OES_standard_derivatives : enable\nuniform float u_time;\nvoid main() { gl_FragColor = vec4(u_time); }",
  ).shader;
  expect(old.version).toBe("100");
  expect(old.source.split("\n").slice(0, 2)).toEqual([
    "#version 100",
    "#extension GL_OES_standard_derivatives : enable",
  ]);
  // The directive has moved, and its line stays, empty.
  expect(old.source.split("\n")[old.added]?.trim()).toBe("");
  expect(old.source.match(/void main/g)).toHaveLength(1);
  expect(
    shaderOf("#version 300 es\nout vec4 c;\nvoid main() { c = vec4(1.0); }").shader,
  ).toMatchObject({ version: "300 es", pointer: false });
});

test("a program without a main, and a version that no browser has, are faults", () => {
  expect(shaderOf("// void mainImage(\nfloat f() { return 1.0; }").faults).toEqual([
    { line: 0, message: NO_MAIN },
  ]);
  expect(shaderOf(`// x\n#version 330 core\n${HEAD}}`).faults).toMatchObject([{ line: 1 }]);
});

test("the picture's words are the first sentence of the first comment", () => {
  expect(titleOf("// A lamp, 1.0 high.\n// More.\nfloat a;")).toBe("A lamp, 1.0 high.");
  expect(titleOf("/* A long\n * name */\n")).toBe("A long name");
  expect(titleOf("float a; // no\n")).toBe("A picture, drawn by the program.");
});

test("a compiler's log becomes a message at the reader's line, one a line", () => {
  const text = `${HEAD}\n  float a = 1;\n  float b = a // no end\n\n  fragColor = vec4(f(a));\n}\nfloat f(float x) { return x; }`;
  const { shader } = shaderOf(text);
  const at = (line: number) => line + 1 + shader.added;
  const log = [
    `ERROR: /shader.frag:${at(1)}:13: '=' :  cannot convert from ' const int' to ' temp highp float'`,
    `ERROR: /shader.frag:${at(1)}:13: '' : compilation terminated`,
    `ERROR: /shader.frag:${at(4)}:3: '' :  syntax error, unexpected IDENTIFIER, expecting COMMA or SEMICOLON`,
    `ERROR: /shader.frag:${at(4)}:20: 'f' : no matching overloaded function found`,
  ].join("\n");
  const found = diagnosticsOf(log, shader, text);
  expect(found.map(({ range, message }) => [range.start.line, message])).toEqual([
    [1, expect.stringContaining("written with a point: 1.0, not 1.")],
    [2, "A ';' is missing at the end of this line."],
    [4, expect.stringContaining("Define it above the place that uses it.")],
  ]);
  expect(found[1]?.range).toEqual({
    start: { line: 2, character: 12 },
    end: { line: 2, character: 13 },
  });
});

test("an error in the lines after the program is told at the program's own end", () => {
  const text = `${HEAD}\n  fragColor = vec4(1.0);\n`;
  const { shader } = shaderOf(text);
  const log = `ERROR: /shader.frag:${shader.added + 5}:1: '' :  syntax error, unexpected end of file`;
  expect(diagnosticsOf(log, shader, text)).toMatchObject([
    { range: { start: { line: 1 } }, message: expect.stringContaining("ends too early") },
  ]);
});

test("a float is written with the digits it needs", () => {
  expect(short("x * 0.17000000178813934326171875f + 78.1999969482421875f, 0.5f")).toBe(
    "x * 0.17f + 78.2f, 0.5f",
  );
});
