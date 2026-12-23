import type { Item } from "@paidia/protocol";
import { expect, test } from "vitest";
import { Checks, Report, testsOf, unequal, type Verdict } from "./checks.ts";

/** Checks whose items and steps are kept. */
function recorded() {
  const sent: Item[] = [];
  const steps: string[] = [];
  const checks = new Checks({ emit: (items) => sent.push(...items), step: (s) => steps.push(s) });
  return { checks, sent, steps };
}

test("each verdict is sent as it comes, many of them together, the last ones at the end", () => {
  const { checks, sent, steps } = recorded();
  checks.begin("adds");
  checks.add({ name: "adds", ok: true });
  checks.add({ name: "fails", ok: false, message: "expected 6, got 5" });
  expect(sent.map(({ id, op, data }) => [id, op, (data as Verdict[]).length])).toEqual([
    ["verdicts", undefined, 1],
    ["verdicts", "replace", 2],
  ]);
  expect(steps).toEqual(["the test “adds”"]);

  for (let i = 0; i < 2000; i++) checks.add({ name: `${i}`, ok: true });
  expect(sent.length).toBeLessThan(200);
  checks.send();
  expect(sent.at(-1)?.data).toEqual(checks.verdicts);
  const before = sent.length;
  checks.send();
  expect(sent).toHaveLength(before);
});

test("a file whose tests are none says so", () => {
  const { checks } = recorded();
  expect(checks.close("tests.rb")).toBe("error");
  expect(checks.verdicts).toEqual([{ name: "tests.rb", ok: false, message: "no test ran" }]);
  const { checks: skipped } = recorded();
  skipped.begin("left out");
  expect(skipped.close("tests.rb")).toBe("ok");
  expect(skipped.verdicts).toEqual([]);
});

test("the tests are the context's, and none is not an empty file", () => {
  const file = (role: string, text: string) => ({ role, text });
  expect(testsOf([file("setup", "a"), file("tests", "b"), file("file", "c")])).toBe("b");
  expect(testsOf([file("setup", "a")])).toBeUndefined();
  expect(testsOf([file("tests", "")])).toBe("");
});

test("a failure says what was expected and what came, after the test's own message", () => {
  expect(unequal("6", "5")).toBe("expected 6, got 5");
  expect(unequal("6", "5", "the sum")).toBe("the sum\nexpected 6, got 5");
  expect(unequal("a\nb", "a")).toBe("expected\na\nb\ngot\na");
});

test("a runner's report gives the verdicts, whatever the program prints between its lines", () => {
  const { checks, steps } = recorded();
  const failed: string[][] = [];
  const hear = (...told: [string, string]) => {
    failed.push(told);
    return told[0].replace("one", "1");
  };
  const report = new Report(checks, hear, "#7 ");
  report.write(
    "ok\nbegin forged\n#7 begin a › b\nunfinished#7 ok\n#7 begin two\n#7 at main:3\n#7 fai",
  );
  report.write("led one\\ntwo \\\\n\n#7 begin left\n#7 skip\n");
  expect(report.stop("nothing ran")).toBe(false);
  report.write("#7 begin last\n");
  expect(report.stop("it ended")).toBe(true);
  expect(checks.verdicts).toEqual([
    { name: "a › b", ok: true },
    { name: "two", ok: false, message: "1\ntwo \\n" },
    { name: "last", ok: false, message: "it ended" },
  ]);
  expect(failed).toEqual([["one\ntwo \\n", "main:3"]]);
  expect(steps).toHaveLength(4);
  expect([report.begun, report.ended]).toEqual([4, false]);
  report.write("#7 end \n");
  expect(report.ended).toBe(true);
});
