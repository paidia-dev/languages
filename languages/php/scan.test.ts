import { describe, expect, test } from "vitest";
import { blank, classOf, cursorAt, declarations, isCode, wordAt } from "./scan.ts";

/** The text without its `|`, and where that was. */
function at(marked: string): [string, number] {
  const offset = marked.indexOf("|");
  return [marked.slice(0, offset) + marked.slice(offset + 1), offset];
}

describe("what is code", () => {
  test("HTML, comments and texts are blanked; offsets and lines stay", () => {
    const text = "<p>one</p>\n<?php # two\n$a = 'three'; /* four\n */ $b ?>\nfive <?= $c ?>";
    const out = blank(text);
    expect(out).toHaveLength(text.length);
    expect(out.split("\n")).toHaveLength(text.split("\n").length);
    for (const word of ["one", "two", "three", "four", "five", "php"])
      expect(out).not.toContain(word);
    for (const word of ["$a = '", "$b", "$c"]) expect(out).toContain(word);
  });

  test("a variable in a double-quoted text or a heredoc is code, in a nowdoc not", () => {
    const text =
      "<?php echo \"x $a->b \\$no\"; echo <<<END\n  hi $c\n  END; echo <<<'RAW'\n$d\nRAW; $e;";
    const out = blank(text);
    for (const word of ["$a->b", "$c", "$e"]) expect(out).toContain(word);
    for (const word of ["hi", "no", "END", "$d", "RAW"]) expect(out).not.toContain(word);
  });

  test("an attribute is not a comment; a closing tag ends a line comment", () => {
    expect(blank("<?php #[Pure] f(); // a ?>b")).toContain("#[Pure] f();");
    expect(blank("<?php // a ?>b<?php c();")).toContain("c();");
  });

  test("a position is in code or not", () => {
    expect(isCode(...at("<?php |"))).toBe(true);
    expect(isCode(...at("<p>|"))).toBe(false);
    expect(isCode(...at("<?php 'a|'"))).toBe(false);
    expect(isCode(...at("<?php // a|"))).toBe(false);
  });
});

describe("the word and the cursor", () => {
  test("a word, with its `$` and what it belongs to", () => {
    expect(wordAt(...at("<?php strl|en($x);"))).toEqual({ word: "strlen", variable: false });
    expect(wordAt(...at("<?php strlen($na|me);"))).toEqual({ word: "name", variable: true });
    expect(wordAt(...at("<?php $a?->fo|o();"))).toEqual({
      word: "foo",
      variable: false,
      access: { operator: "->", receiver: "$a" },
    });
    expect(wordAt(...at("<?php A\\B::$fo|o;"))).toEqual({
      word: "foo",
      variable: true,
      access: { operator: "::", receiver: "A\\B" },
    });
    expect(wordAt(...at("<?php 'strl|en';"))).toBeUndefined();
    expect(wordAt(...at("<?php 1|2;"))).toBeUndefined();
  });

  test("a chain's receiver is not known", () => {
    expect(wordAt(...at("<?php $a->b->fo|o;"))?.access).toEqual({ operator: "->" });
    expect(wordAt(...at("<?php f()->fo|o;"))?.access).toEqual({ operator: "->" });
  });

  test("what is typed so far, which may be nothing", () => {
    expect(cursorAt(...at("<?php str|"))).toEqual({ word: "str", variable: false });
    expect(cursorAt(...at("<?php $|"))).toEqual({ word: "", variable: true });
    expect(cursorAt(...at('<?php "a $|"'))).toEqual({ word: "", variable: true });
    expect(cursorAt(...at("<?php $a->|"))).toEqual({
      word: "",
      variable: false,
      access: { operator: "->", receiver: "$a" },
    });
    expect(cursorAt(...at("<?php /* a| */"))).toBeUndefined();
    expect(cursorAt(...at("<p>a|"))).toBeUndefined();
  });
});

const PROGRAM = `<?php
namespace App;
const LIMIT = 3;
abstract class Animal implements \\Countable
{
    use Named, Aged;
    public const int LEGS = 4;
    protected static ?int $made = null;
    public string $colour { get => $this->name; }
    public function __construct(private readonly string $name, int $age = 1) {}
    public function speak(string $to = "you"): string { $local = function () {}; return "a"; }
    public static function make(): static { return new static(); }
}
enum Suit: string { case Hearts = 'H'; case Spades = 'S'; const Wild = self::Spades; }
function greet(Animal $animal, int ...$more): ?string { return null; }
$pet = new Animal('Rex');
`;

describe("declarations", () => {
  const { names, classes } = declarations(PROGRAM);
  test("functions, constants and variables outside classes", () => {
    const shown = names.map((n) => `${n.kind} ${n.name}`);
    expect(shown).toContain("function greet");
    expect(shown).toContain("constant LIMIT");
    expect(shown).toContain("variable pet");
    expect(shown).not.toContain("function speak");
    expect(shown).not.toContain("variable this");
    expect(names.find((n) => n.name === "greet")).toMatchObject({
      signature: "function greet(Animal $animal, int ...$more): ?string",
      line: 14,
    });
  });

  test("a class, what it inherits and its members", () => {
    const [animal, suit] = classes;
    expect(animal).toMatchObject({
      name: "Animal",
      signature: "abstract class Animal implements \\Countable",
      parents: ["Countable", "Named", "Aged"],
      line: 4,
    });
    expect(animal?.members.map((m) => [m.kind, m.name, m.isStatic])).toEqual([
      ["method", "__construct", false],
      ["property", "name", false],
      ["method", "speak", false],
      ["method", "make", true],
      ["property", "made", true],
      ["property", "colour", false],
      ["constant", "LEGS", true],
    ]);
    expect(animal?.members.find((m) => m.name === "speak")?.signature).toBe(
      'public function speak(string $to = "you"): string',
    );
    expect(suit?.parents).toEqual(["BackedEnum"]);
    expect(suit?.members.map((m) => `${m.kind} ${m.name}`)).toEqual([
      "constant Wild",
      "case Hearts",
      "case Spades",
    ]);
  });

  test("the class of a receiver", () => {
    const type = (marked: string, receiver: string) => {
      const [text, offset] = at(marked);
      return classOf(text, offset, receiver, declarations(text).classes);
    };
    expect(type(`${PROGRAM}$pet->|`, "$pet")).toBe("Animal");
    expect(type("<?php function f(?\\A\\B $x) { $x->| }", "$x")).toBe("B");
    expect(type("<?php try {} catch (Error $e) { $e->| }", "$e")).toBe("Error");
    expect(type("<?php class C extends D { function f() { $this->| } }", "$this")).toBe("C");
    expect(type("<?php class C extends D { function f() { parent::| } }", "parent")).toBe("D");
    expect(type("<?php echo $x; $x->|", "$x")).toBeUndefined();
    expect(type("<?php $x = new A; $x = new B; $x->|", "$x")).toBe("B");
  });
});
