import { expect, it } from "vitest";
import { summaries } from "./documentation.ts";

it("keeps the summary and what is returned of each member that has them", () => {
  const xml = `<doc><members>
    <member name="M:A.F(System.Int32)">
      <summary>Adds
        <paramref name="x" />.</summary>
      <param name="x">A number.</param>
      <returns>The sum.</returns>
    </member>
    <member name="F:A.g"><remarks>Nothing said.</remarks></member>
    <member name="T:A"><summary>All.</summary></member>
  </members></doc>`;
  expect(summaries(xml)).toEqual([
    [
      "M:A.F(System.Int32)",
      '<summary>Adds <paramref name="x" />.</summary><returns>The sum.</returns>',
    ],
    ["T:A", "<summary>All.</summary>"],
  ]);
});
