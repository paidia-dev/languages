import { describe, expect, it } from "vitest";
import { commandAt, reaches, upTo } from "./stopped.ts";

const text = "def a := 1\n\n#eval loop\n#eval 2\n";
/** The end of the first command, from which a server may count the second. */
const place = { line: 0, character: 10 };

describe("a command that does not end", () => {
  it("begins after the space before it, and what is above it stays", () => {
    expect(commandAt(text, place)).toEqual({
      start: { line: 2, character: 0 },
      end: { line: 2, character: 10 },
    });
    expect(upTo(text, place)).toBe("def a := 1\n\n");
  });

  it("is given up by an edit of it or above it, not by one below", () => {
    const next = /\n(?=\S)/;
    expect(reaches(text, text.replace("loop", "3"), place, next)).toBe(true);
    expect(reaches(text, text.replace("a :=", "b :="), place, next)).toBe(true);
    expect(reaches(text, text.replace("#eval 2", "#eval 3"), place, next)).toBe(false);
    expect(reaches(text, `${text}#eval 4\n`, place, next)).toBe(false);
  });
});
