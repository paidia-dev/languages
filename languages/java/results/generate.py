"""Writes Java programs about `try`, to compare the Java package with the JDK's `java`.

For a new version of TeaVM, or a change of one of its patches that touch its compiler
(modules/languages/_java/library: `catch-values`, `try-blocks`, `waiting-branches`, `null-values`,
`locals`). What these mend was found so (docs/plan.md L38): a fault may show in one method of a
thousand, as another value, a program that stops or a module that the browser refuses. No check
runs this script.

  python3 languages/java/results/generate.py <jdk> <dir> <first seed> <classes> [<methods>]
  node languages/java/results.check.ts <package-dir> <jdk> <dir>

The first command writes the classes, of 50 methods each; the same seed gives the same class. The
second runs each in the package and with `java`, and prints the lines that differ. A line is
`<method>/<argument>`, the steps the method took with the values of its variables, and how it
ended. Where TeaVM fails on a class, or the browser refuses it, <methods> (`3,17`) keeps these
methods alone, to find the one. A find goes into `handlers.java` by hand, as short as it gets.

Methods with an even number have variables of many types, in expressions, lambdas and inner
classes. Those with an odd one are short, with a few variables of one type that are mostly copied,
compared and set to null. The class around them is that of `generated-handlers.java`: its methods
throw for some numbers and give null for others, and end a program that takes too long.
"""

import os
import random
import re
import subprocess
import sys
import tempfile

# A type: its empty value, how one is made of a number, and how a number is read from it.
TYPES = {
    "int": ("0", ["{}"], ["{}"]),
    "long": ("0L", ["{} * 3L", "1L << {}"], ["(int) (5 / {})", "(int) {}"]),
    "double": ("0.0", ["{} / 2.0"], ["(int) {}"]),
    "boolean": ("false", ["{} > 1"], ["({} ? 1 : 0)"]),
    "char": ("'a'", ["(char) ('a' + ({} & 7))"], ["({} - 'a')"]),
    "String": ("null", ["ts({})", '"s" + {}'], ["{}.length()"]),
    "Integer": ("null", ["ti({})", "Integer.valueOf({})"], ["({} + 1)"]),
    "Object": ("null", ["tob({})"], ["{}.toString().length()", "((String) {}).length()"]),
    "int[]": ("null", ["ta({})", "new int[] {{{}, 7}}"], ["{}[1]", "{}.length"]),
    "K": ("null", ["tk({})", "new K({})", "new K()"], ["{}.v"]),
    "P": ("null", ["tp({})", 'new P({}, "p")'], ["{}.v", "{}.s().length()"]),
    "List<Integer>": ("null", ["new ArrayList<>(List.of({}, 2))"], ["{}.get(2)", "{}.size()"]),
}
CALLS = ["t({})", "t({})", "th({}, 3)", "(9 / ({} % 3))", "AR[{} & 7]", "LI.get({} & 3)"]
THROWN = ["IllegalStateException", "IllegalArgumentException", "NullPointerException", "Own"]
CAUGHT = [*THROWN, "ArithmeticException", "IndexOutOfBoundsException", "ClassCastException"]


class Method:
    """One method. A scope lists the variables: name, type, and whether they can be set.

    A statement is its text and whether what follows it can be reached. `leaves` are the labels
    that it may leave by: name, whether that is a loop, and a list that is filled when it is left.
    """

    def __init__(self, r, index):
        self.r, self.index, self.steps, self.many = r, index, 0, index % 2 == 0
        self.size = r.randint(8, 30) if self.many else r.randint(5, 14)
        self.waits = r.random() < 0.4

    def step(self):
        self.steps += 1
        return self.steps

    def name(self, scope, kind, settable=False):
        names = [n for n, k, s in scope if k == kind and (s or not settable)]
        return self.r.choice(names) if names else None

    def number(self, scope, depth):
        """A number: a variable or a digit, or with some depth a result, which may throw."""
        r, k = self.r, self.r.random()
        if depth == 0 or k < 0.2:
            return self.name(scope, "int") if r.random() < 0.8 else str(r.randint(0, 9))
        if k < 0.35:
            one, two = self.number(scope, depth - 1), self.number(scope, depth - 1)
            return f"({one} {r.choice('+-*^&')} {two})"
        if k < 0.6:
            call = "z({})" if self.waits and r.random() < 0.4 else r.choice(CALLS)
            return call.format(self.number(scope, depth - 1))
        if k < 0.65:
            one, two = self.number(scope, 0), self.number(scope, 0)
            return f"({self.condition(scope)} ? {one} : {two})"
        if k < 0.7:
            return f"({self.name(scope, 'int', True)} += {self.number(scope, 0)})"
        name, kind, _ = r.choice(scope)
        return r.choice(TYPES[kind][2]).format(name)

    def value(self, scope, kind):
        r, k, same = self.r, self.r.random(), self.name(scope, kind)
        if same and k < 0.35:
            return same
        if k < 0.47:
            return TYPES[kind][0]
        if same and k < 0.52 and TYPES[kind][0] == "null":
            return f"({kind}) id({same})"
        depth = r.randint(0, 2) if self.many else 0
        return r.choice(TYPES[kind][1]).format(self.number(scope, depth))

    def condition(self, scope):
        r, k = self.r, self.r.random()
        name, kind, _ = r.choice(scope)
        empty, _, reads = TYPES[kind]
        if k < 0.45:
            return f"c({r.randint(2, 4)})"
        if k < 0.75:
            return f"{name} {r.choice(['==', '!='])} {r.choice([empty, self.name(scope, kind)])}"
        if k < 0.85:
            return f"{name} != {empty} && {r.choice(reads).format(name)} > {r.randint(0, 3)}"
        return f"{self.number(scope, 1)} % 3 == {r.randint(0, 2)}"

    def show(self, scope):
        r, shown = self.r, []
        for name, kind, _ in r.sample(scope, min(len(scope), r.randint(2, 7))):
            empty, _, reads = TYPES[kind]
            read = f"{name} == {empty} ? null : (Object) {r.choice(reads).format(name)}"
            shown.append(r.choice([name, f"{name} == {empty}", read]))
        return f"o({self.step()}, {', '.join(shown)});"

    def simple(self, scope):
        r, k = self.r, self.r.random()
        name, kind, _ = r.choice([v for v in scope if v[2]])
        if k < 0.1 and kind == "K":
            other = self.name(scope, "K")
            return r.choice([f"{name}.v++;", f"{name}.k = {other};", f"{name} = {other}.k;"])
        if k < 0.1 and kind == "int[]":
            return f"{name}[{self.number(scope, 0)} & 3] += {self.number(scope, 1)};"
        if k < 0.5:
            return f"{name} = {self.value(scope, kind)};"
        if k < 0.75:
            other, of, _ = r.choice(scope)
            read = r.choice(TYPES[of][2]).format(other)
            return f"{self.name(scope, 'int', True)} {r.choice(['=', '+=', '-='])} {read};"
        if k < 0.85:
            call = "z" if self.waits and r.random() < 0.5 else "t"
            return f"{self.name(scope, 'int', True)} = {call}({self.number(scope, 0)});"
        if k < 0.9:
            return f'if ({self.condition(scope)}) throw new {r.choice(THROWN)}("m{self.step()}");'
        return self.show(scope)

    def block(self, scope, depth, leaves, most=3):
        scope, out, goes_on = list(scope), [], True
        for _ in range(self.r.randint(1, most)):
            if self.r.random() < 0.1:
                kind, name = self.r.choice(scope)[1], f"v{self.step()}"
                out.append(f"{kind} {name} = {self.value(scope, kind)};")
                scope.append((name, kind, True))
                continue
            text, goes_on = self.statement(scope, depth, leaves)
            out.append(text)
            if not goes_on:
                break
        return " ".join(out), goes_on

    def statement(self, scope, depth, leaves):
        r, k = self.r, self.r.random()
        self.size -= 1
        if depth <= 0 or self.size < 0 or k < 0.35:
            return self.simple(scope), True
        if k < 0.43:
            return f"if ({self.condition(scope)}) {self.leave(scope, leaves)}", True
        if k < 0.53:
            yes, a = self.block(scope, depth - 1, leaves)
            no, b = self.block(scope, depth - 1, leaves)
            if r.random() < 0.5:
                return f"if ({self.condition(scope)}) {{ {yes} }}", True
            return f"if ({self.condition(scope)}) {{ {yes} }} else {{ {no} }}", a or b
        if k < 0.65:
            return self.loop(scope, depth, leaves)
        if k < 0.88:
            return self.try_(scope, depth, leaves)
        if k < 0.92:
            body, goes_on = self.block(scope, depth - 1, leaves)
            locks = [n for n, kind, _ in scope if TYPES[kind][0] == "null" and kind != "Integer"]
            return f"synchronized ({r.choice(['LOCK', *locks])}) {{ {body} }}", goes_on
        if k < 0.96 or not self.many:
            return self.switch(scope, depth, leaves)
        return self.inner(scope, depth)

    def leave(self, scope, leaves):
        if not leaves or self.r.random() < 0.25:
            return f"return {self.number(scope, 0)};"
        label, is_loop, left = self.r.choice(leaves)
        if is_loop and self.r.random() < 0.5:
            return f"continue {label};"
        left.append(True)
        return f"break {label};"

    def loop(self, scope, depth, leaves):
        r, n, left = self.r, self.step(), []
        head, tail, own = r.choice([
            (f"for (int i{n} = 0; i{n} < 4; i{n}++)", "", [(f"i{n}", "int", False)]),
            (f"for (int i{n} : AR)", "", [(f"i{n}", "int", True)]),
            (f"while ({self.condition(scope)})", "", []),
            ("do", f" while ({self.condition(scope)});", []),
            ("for (;;)", "", []),
        ])
        fuel = r.choice(["e();", "if (!f()) break;"])
        make = self.try_ if r.random() < 0.5 else self.block
        body, _ = make(scope + own, depth - 1, [*leaves, (f"l{n}", True, left)])
        goes_on = head != "for (;;)" or "break" in fuel or bool(left)
        return f"l{n}: {head} {{ {fuel} {body} }}{tail}", goes_on

    def try_(self, scope, depth, leaves):
        r, n = self.r, self.step()
        body, goes_on = self.block(scope, depth - 1, leaves, 4)
        resource = ""
        if r.random() < 0.15:
            resource = f"(var r{n} = {'z' if self.waits else ''}res({self.number(scope, 0)}, 3)) "
        text = f"try {resource}{{ {body} }}"
        kinds = r.sample(CAUGHT, r.randint(0, 2))
        if r.random() < 0.5:
            kinds = [*kinds[:1], r.choice(["RuntimeException", "Throwable"])]
        elif len(kinds) == 2 and r.random() < 0.3:
            kinds = [" | ".join(kinds)]
        for i, kind in enumerate(kinds):
            body, ends = self.block(scope, depth - r.randint(1, 2), leaves, 2)
            said = f"o({self.step()}, x{n}_{i}); {self.show(scope)}"
            text += f" catch ({kind} x{n}_{i}) {{ {said} {body} }}"
            goes_on = goes_on or ends
        if not kinds and not resource or r.random() < 0.3:
            body, ends = self.block(scope, depth - 2, leaves if r.random() < 0.3 else [], 2)
            text += f" finally {{ {self.show(scope)} {body} }}"
            goes_on = goes_on and ends
        return text, goes_on

    def switch(self, scope, depth, leaves):
        r, n, left, cases, goes_on = self.r, self.step(), [], "", False
        arrow = r.random() < 0.5
        for label in ["case 0", "case 1, 2", "default"]:
            body, ends = self.block(scope, depth - 1, [*leaves, (f"l{n}", False, left)], 2)
            stops = not arrow and ends and r.random() < 0.6
            cases += f"{label}{' ->' if arrow else ':'} {{ {body}{f' break l{n};' if stops else ''} }} "
            goes_on = goes_on or stops or ends and (arrow or label == "default")
        return f"l{n}: switch ({self.number(scope, 1)} & 3) {{ {cases}}}", goes_on or bool(left)

    def inner(self, scope, depth):
        """A lambda or an inner class, which sees some variables as they are now."""
        r, n = self.r, self.step()
        seen = r.sample(scope, min(len(scope), 3))
        own = [(f"c{n}_{i}", kind, False) for i, (_, kind, _) in enumerate(seen)]
        copies = " ".join(f"final {k} {c} = {v};" for (c, k, _), (v, _, _) in zip(own, seen))
        body, goes_on = self.block([*own, (f"w{n}", "int", True)], depth - 1, [])
        body = f"{{ int w{n} = 1; {body}{f' return w{n};' if goes_on else ''} }}"
        made = r.choice([f"() -> {body}", f"new IntSupplier() {{ public int getAsInt() {body} }}"])
        result = self.name(scope, "int", True)
        return f"{{ {copies} IntSupplier g{n} = {made}; {result} = g{n}.getAsInt(); }}", True

    def text(self):
        r = self.r
        if self.many:
            kinds = [r.choice(list(TYPES)) for _ in range(r.randint(2, 7))]
        else:
            kinds = [r.choice(["K", "K", "K", *TYPES])] * r.randint(2, 4)
        scope, head = [("a", "int", True), ("b", "int", True)], "int b = 1;"
        for i, kind in enumerate(kinds):
            made = r.choice(TYPES[kind][1]).format(r.choice("ab"))
            head += f" {kind} p{i} = {r.choice([TYPES[kind][0], made])};"
            scope.append((f"p{i}", kind, True))
        make = r.choice([self.loop, self.loop, self.try_, self.block])
        body, goes_on = make(scope, 4 if self.many else 3, [])
        end = f" {self.show(scope)} return a;" if goes_on else ""
        lock = "synchronized " if r.random() < 0.1 else ""
        return f"  static {lock}int m{self.index}(int a) {{ {head} {body}{end} }}\n"


def java_class(jdk, seed, only):
    """The class of a seed, without the methods that javac refuses, such as for a loop on `true`."""
    with open(os.path.join(os.path.dirname(__file__), "generated-handlers.java")) as file:
        head = re.search(r"^import .*?(?=^  static int h0_0\()", file.read(), re.M | re.S)[0]
    r = random.Random(seed)
    methods = {i: Method(random.Random(r.random()), i).text() for i in range(50)}
    if only:
        methods = {i: methods[i] for i in only}
    while True:
        runs = "".join(f"    for (int i = 0; i < 4; i++) run({i}, i, Main::m{i});\n" for i in methods)
        main = f"  public static void main(String[] args) {{\n{runs}  }}\n}}\n"
        text = head + "".join(methods.values()) + main
        with tempfile.TemporaryDirectory() as made:
            path = os.path.join(made, "Main.java")
            with open(path, "w") as file:
                file.write(text)
            javac = [f"{jdk}/bin/javac", "-nowarn", "-Xmaxerrs", "1000", "-d", made, path]
            said = subprocess.run(javac, capture_output=True, text=True).stderr
        lines = text.split("\n")
        refused = {
            int(m[1])
            for at in re.findall(r"Main\.java:(\d+): error", said)
            if (m := re.search(r"int m(\d+)\(int a", lines[int(at) - 1]))
        }
        if not refused:
            assert "error" not in said, said
            return text
        methods = {i: method for i, method in methods.items() if i not in refused}


if __name__ == "__main__":
    jdk, out, first, classes = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    only = [int(i) for i in sys.argv[5].split(",")] if len(sys.argv) > 5 else None
    os.makedirs(out, exist_ok=True)
    for seed in range(first, first + classes):
        with open(os.path.join(out, f"g{seed}.java"), "w") as file:
            file.write(java_class(jdk, seed, only))
