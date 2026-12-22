import { describe, expect, it } from "vitest";
import { Text } from "./text.ts";

describe("Text", () => {
  it("maps bytes to UTF-16 units and to positions", () => {
    const text = new Text("% λ→𝕏\nab");
    const bytes = new TextEncoder().encode("% λ→𝕏\n").length;
    expect(text.fromBytes(bytes)).toBe(7);
    expect(text.position(8)).toEqual({ line: 1, character: 1 });
    expect(text.fromBytes(bytes + 2)).toBe(9);
    expect(new Text("abc").fromBytes(2)).toBe(2);
  });

  it("maps a position to an offset, within its line", () => {
    const text = new Text("ab\ncd");
    expect(text.offset({ line: 1, character: 1 })).toBe(4);
    expect(text.offset({ line: 0, character: 9 })).toBe(2);
    expect(text.offset({ line: 5, character: 0 })).toBe(5);
  });
});
