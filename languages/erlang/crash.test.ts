import { expect, test } from "vitest";
import { reports, stamp } from "./crash.ts";

const at = new Date(2026, 11, 5, 14, 3, 9, 120);
const dump = (kind: string, reason: string) =>
  [
    "CRASH ",
    "======",
    "pid: <0.13.0>",
    "",
    "Stacktrace:",
    '[{crash,worker,1,[{file,"main.erl"},{line,5}]}]',
    "",
    "cp: #CP<module: 1, label: 2, offset: 3>",
    "",
    `x[0]: ${kind}`,
    `x[1]: ${reason}`,
    "x[2]: []",
    "",
    "**End Of Crash Report**",
    "",
  ].join("\n");

test("a date as Erlang's reports write it", () => {
  expect(stamp(at)).toBe("5-Dec-2026::14:03:09.120000");
});

test("a process that dies of an error is reported as Erlang does", () => {
  expect(reports(`${dump("error", "badarith")}CRA`, at)).toEqual({
    reports: [
      "=ERROR REPORT==== 5-Dec-2026::14:03:09.120000 ===",
      "Error in process <0.13.0> with exit value:",
      '{badarith,[{crash,worker,1,[{file,"main.erl"},{line,5}]}]}',
      "",
      "",
    ].join("\n"),
    rest: "CRA",
  });
});

test("a throw no one catches is a nocatch, an exit is no error", () => {
  expect(reports(dump("throw", "oops"), at).reports).toContain("\n{{nocatch,oops},[{crash");
  expect(reports(dump("exit", "shutdown"), at).reports).toBe("");
});
