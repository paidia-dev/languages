import { describe, expect, test } from "vitest";
import { KEYWORDS, lex } from "./lex.ts";

const texts = (source: string) => lex(source).tokens.map((t) => t.text);

describe("lex", () => {
  test("tokens have their offsets, comments are skipped", () => {
    const { tokens, error } = lex("val x (* a (* nested *) b *) = 1");
    expect(error).toBeUndefined();
    expect(tokens.map((t) => [t.text, t.start, t.end])).toEqual([
      ["val", 0, 3],
      ["x", 4, 5],
      ["=", 29, 30],
      ["1", 31, 32],
    ]);
  });

  test("numbers: negative, hexadecimal, word, real", () => {
    expect(texts("~1 0x1F 0w5 0wx1f 1.5 1e3 1.5E~3 12")).toEqual([
      "~1",
      "0x1F",
      "0w5",
      "0wx1f",
      "1.5",
      "1e3",
      "1.5E~3",
      "12",
    ]);
  });

  test("a `~` before a letter is the negation function, not part of a number", () => {
    expect(texts("~x")).toEqual(["~", "x"]);
    expect(texts("x-1")).toEqual(["x", "-", "1"]);
  });

  test("identifiers: alphanumeric with primes, symbolic, long, type variables", () => {
    const kinds = lex("a' +++ List.map S.+ 'a ''b").tokens.map((t) => [t.text, t.kind]);
    expect(kinds).toEqual([
      ["a'", "id"],
      ["+++", "id"],
      ["List.map", "longid"],
      ["S.+", "longid"],
      ["'a", "tyvar"],
      ["''b", "tyvar"],
    ]);
  });

  test("reserved words and reserved symbols are keywords", () => {
    const kinds = lex("fun f x => x | _ -> :> ...").tokens.map((t) => t.kind);
    expect(kinds).toEqual([
      "keyword",
      "id",
      "id",
      "keyword",
      "id",
      "keyword",
      "keyword",
      "keyword",
      "keyword",
      "keyword",
    ]);
  });

  test("strings with escapes and gaps, and characters", () => {
    expect(texts('"a\\nb\\"c" #"x" "one \\   \\ two"')).toEqual([
      '"a\\nb\\"c"',
      '#"x"',
      '"one \\   \\ two"',
    ]);
  });

  test("an unterminated comment or string ends the tokens, with the error's place", () => {
    const comment = lex("val x = 1 (* open");
    expect(comment.tokens.map((t) => t.text)).toEqual(["val", "x", "=", "1"]);
    expect(comment.error).toMatchObject({ start: 10, message: "Unterminated comment." });
    const string = lex('val s = "abc\nval t = 1');
    expect(string.tokens).toHaveLength(3);
    expect(string.error?.start).toBe(8);
  });

  test("a character that is no token is an error", () => {
    expect(lex("val x = {1}").error).toBeUndefined();
    expect(lex("val x = 1 ¿").error).toMatchObject({ start: 10, end: 11 });
    expect(lex("val ' = 1").error?.message).toBe("Invalid type variable.");
  });

  test("an illegal character outside the BMP is one character of two UTF-16 units", () => {
    expect(lex("val x = 😀").error).toMatchObject({
      start: 8,
      end: 10,
      message: 'Illegal character "😀".',
    });
  });

  test("every letter keyword lexes as a keyword", () => {
    for (const word of KEYWORDS) expect(lex(word).tokens[0]?.kind).toBe("keyword");
  });
});
