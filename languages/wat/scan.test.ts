import { expect, test } from "vitest";
import { declarationAt, inComment, scan, visible } from "./scan.ts";

const source = `(module
  (type $t (func (param i32) (result i32))) ;; $comment
  (import "console" "log" (func $log (param i32)))
  (table $tab 1 funcref)
  (global $g (mut i32) (i32.const 0))
  (func $f (export "f") (param $x i32) (result i32) (local $y i64)
    (block $out (loop $again (br_if $out (local.get $x)) (br_table $again $out)))
    (call_indirect $tab (type $t) (i32.const 1) (local.get $x)))
  (func $g (param $x f64) (block $out (br $out)) (global.set $g (call $f (i32.const 1))))
  (export "h" (func $f)) (start $g)`;
const scanned = scan(source);
/** The declaration of the name that follows the last `before`. */
const after = (before: string) =>
  declarationAt(scanned, source.lastIndexOf(before) + before.length)?.signature;

test("each name is declared once, with its own line", () => {
  expect(scanned.declarations.map((d) => `${d.kind} ${d.name}`)).toEqual([
    ...["type $t", "func $log", "table $tab", "global $g", "func $f", "param $x", "local $y"],
    ...["label $out", "label $again", "func $g", "param $x", "label $out"],
  ]);
  expect(after("(call ")).toBe('(func $f (export "f") (param $x i32) (result i32))');
});

test("a name is looked up by the word before it, in its own function", () => {
  expect(after("(global.set ")).toBe("(global $g (mut i32) (i32.const 0))");
  expect(after("(start ")).toBe("(func $g (param $x f64))");
  expect(after("(local.get ")).toBe("(param $x i32)");
  expect(after("(call_indirect ")).toBe("(table $tab 1 funcref)");
  expect(after("(br_table $again ")).toBe("block $out");
  expect(after('(export "h" (func ')).toBe(after("(call "));
});

test("the names a word can take", () => {
  const names = (word: string, at: string) =>
    visible(scanned, source.indexOf(at), word).map((d) => d.name);
  expect(names("br", "(br $out)")).toEqual(["$out"]);
  expect(names("local.get", "(br_if")).toEqual(["$x", "$y"]);
  expect(names("call", "(br_if")).toEqual(["$log", "$f", "$g"]);
});

test("a label ends with its block, folded or flat", () => {
  const text = `(func
    block $a (loop $a (br $a)) br $a
      if $b nop else br $b end $b
    end $a
    (block $c (then block $d)) br $c br $d)`;
  const scan1 = scan(text);
  const target = (use: string) => {
    const found = declarationAt(scan1, text.indexOf(use) + use.length);
    return found && text.slice(0, found.end).split("\n").length + found.signature;
  };
  expect(["(br $a", ") br $a", "br $b", "end $b", "end $a", "br $c", "br $d"].map(target)).toEqual([
    "2loop $a",
    "2block $a",
    "3if $b",
    "3if $b",
    "2block $a",
    undefined,
    undefined,
  ]);
});

test("where comments are", () => {
  const text = '(a) ;; b\n(; c (; d ;) e ;) f "(;" (; g';
  const inside = [...text].map((_, i) => (inComment(text, i) ? text[i] : "")).join("");
  expect(inside).toBe(" b\n c (; d ;) e ;) g");
  expect(inComment(text, text.length)).toBe(true);
});

test("strings, nested comments and text that does not end", () => {
  const words = (text: string) => scan(text).tokens.map((t) => t.text);
  expect(words('(data "\\"(;" (; a (; b ;) c ;) x)')).toEqual(["(", "data", '"\\"(;"', "x", ")"]);
  expect(words("(func (; never")).toEqual(["(", "func"]);
  expect(words('"a\n$b')).toEqual(['"a', "$b"]);
});
