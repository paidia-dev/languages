import { expect, test } from "vitest";
import { withoutNulls } from "./answers.ts";

test("withoutNulls leaves out each member that is null, and keeps an answer that is", () => {
  expect(withoutNulls([{ title: "Fix", kind: null, edit: { changes: null, n: [0, ""] } }])).toEqual(
    [{ title: "Fix", edit: { n: [0, ""] } }],
  );
  expect(withoutNulls(null)).toBeNull();
});
