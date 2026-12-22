import { expect, test } from "vitest";
import { Room } from "./show.ts";

test("printed text is cut by its size as JSON, where a line end is two characters", () => {
  const piece = 1 << 20;
  const cutAfter = (text: string) => {
    const room = new Room();
    for (let printed = 0; ; ) {
      const { text: fits, full } = room.take(text);
      printed += fits.length;
      if (full === undefined) continue;
      expect(full).toContain(printed.toLocaleString("en-US"));
      expect(room.take(text)).toEqual({ text: "" });
      return printed / piece;
    }
  };
  expect(cutAfter("x".repeat(piece))).toBe(28);
  expect(cutAfter("\n".repeat(piece))).toBe(14);
});
