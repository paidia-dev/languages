import { expect, test } from "vitest";
import { assemblyListing, coreListing, strings } from "./listing.ts";

test("a list of characters is a string literal, any other list stays", () => {
  expect(strings("([72|[105|[10]]], [N])")).toBe('("Hi\\n", [N])');
  expect(strings("[1|[2|[3]]]")).toBe("[1|[2|[3]]]");
  expect(strings("[[72|[105]]]")).toBe('["Hi"]');
  expect(strings("[72|[105|_1]]")).toBe("[72|[105|_1]]");
  expect(strings("[65]")).toBe("[65]");
});

test("Core Erlang's line comments become links", () => {
  const core = [
    "'main'/0 =",
    "    %% Line 4",
    "    fun () ->",
    "\tcall 'io':'format'",
    "\t    ([72|[105]])",
    "",
  ].join("\n");
  expect(coreListing(core)).toEqual({
    text: "'main'/0 =\n    fun () ->\n        call 'io':'format'\n            (\"Hi\")\n",
    from: [{ line: 1, source: 4 }],
  });
});

test("BEAM's line instructions become links, up to the next line or label", () => {
  const code = [
    "{function, main, 0, 2}.",
    "  {label,1}.",
    '    {line,[{location,"main.erl",4}]}.',
    "    {func_info,{atom,a},{atom,main},0}.",
    "  {label,2}.",
    "    {move,nil,{x,0}}.",
    "    {line,[]}.",
    "    return.",
    "",
  ].join("\n");
  expect(assemblyListing(code)).toEqual({
    text: [
      "{function, main, 0, 2}.",
      "  {label,1}.",
      "    {func_info,{atom,a},{atom,main},0}.",
      "  {label,2}.",
      "    {move,nil,{x,0}}.",
      "    return.",
      "",
    ].join("\n"),
    from: [{ line: 2, source: 4 }],
  });
});
