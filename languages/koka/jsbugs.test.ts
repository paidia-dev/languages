import { describe, expect, it } from "vitest";
import { hazardMessages, tailCallHazards } from "./jsbugs.ts";

// What Koka's JavaScript backend writes for a red-black tree's `balance-red`
// (the fbip sample of Koka's repository), trimmed to one branch.
const WRONG = `
export function balance_red(z, l, k, v, r) { tailcall: while(1)
{
  if (z._tag === 2) {
    {
      // tail call
      var _x8 = Node(Black, l, k, v, r);
      var _x9 = Node(Black, z.rchild, z.zip.key, z.zip.value, z.zip.rchild);
      z = z.zip.zip;
      l = _x8;
      k = z.key;
      v = z.value;
      r = _x9;
      continue tailcall;
    }
  }
}}
`;

const RIGHT = `
export function ins(t, k, v, z) { tailcall: while(1)
{
  if (t !== null) {
    {
      // tail call
      var _x10 = NodeL(t.color, z, t.key, t.value, t.rchild);
      t = t.lchild;
      z = _x10;
      continue tailcall;
    }
  }
}}
`;

describe("tailCallHazards", () => {
  it("finds a parameter read after it was assigned", () => {
    expect(tailCallHazards(WRONG)).toEqual([
      { fun: "balance_red", assigned: "z", read: "k" },
      { fun: "balance_red", assigned: "z", read: "v" },
    ]);
  });

  it("accepts a tail call that computes from temporaries and its own parameter", () => {
    expect(tailCallHazards(RIGHT)).toEqual([]);
  });

  it("ignores a name that only ends in the parameter's", () => {
    const js =
      "function f(z, k) { tailcall: while(1) {\n// tail call\nz = z.next;\nk = other.z + az;\ncontinue tailcall;\n}}";
    expect(tailCallHazards(js)).toEqual([]);
  });
});

describe("hazardMessages", () => {
  it("marks the function's declaration", () => {
    const source = "type t\n  A\n\nfip fun balance-red(z : t) : t\n  z\n";
    const [message, ...rest] = hazardMessages(WRONG, source);
    expect(rest).toEqual([]);
    expect(message).toMatchObject({ line: 4, column: 5, severity: "error" });
    expect(message?.message).toContain("`balance_red`");
    expect(message?.message).toContain("`z`");
    expect(message?.message).toContain("`k`, `v`");
  });

  it("says nothing of correct code", () => {
    expect(hazardMessages(RIGHT, "fun ins() 1")).toEqual([]);
  });
});
