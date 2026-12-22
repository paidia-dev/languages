"""Writes Java programs that call the class library, to compare the package with the JDK's `java`.

For a new version of TeaVM, or a change of its library's patches or of the classes taken from
OpenJDK (modules/languages/_java; docs/plan.md L38). No check runs this script.

  python3 languages/java/results/library.py <jdk> <package-dir>/sdk.bin <dir> <first seed> <files>
  node languages/java/results.check.ts <package-dir> <jdk> <dir>

The first command asks the JDK, by reflection, for the public methods of CLASSES, and `sdk.bin` for
those that the package's library has. It writes files of 40 programs each; the same seed gives the
same file. A program makes an object and takes some ten steps with it: calls with values at their
edges and with other objects, of both libraries, and walks that change what they walk over. The
methods called least so far come first. `methods.txt` in <dir> counts the methods and names those
that are missing. The second command runs each file in the package and with `java` and prints the
lines that differ. A line is `<program>/<step>`, the method, its result, and what the first object
is after it. What docs/plan.md names as other than Java's is not called (`SKIP`, `named`), so what
differs is new; it goes into a program beside this one by hand.
"""

import collections
import os
import random
import re
import subprocess
import sys
import tempfile

I, S, O = "java.lang.Integer", "java.lang.String", "java.lang.Object"
CLASSES = """java.lang: String StringBuilder Character Integer Long Double Float Short Byte Boolean Math
java.util: Arrays Collections Objects Optional OptionalInt OptionalLong OptionalDouble Random
 Scanner BitSet StringTokenizer StringJoiner IntSummaryStatistics LongSummaryStatistics
 DoubleSummaryStatistics ArrayList LinkedList Vector Stack ArrayDeque PriorityQueue HashMap
 LinkedHashMap TreeMap Hashtable IdentityHashMap WeakHashMap EnumMap HashSet LinkedHashSet
 TreeSet EnumSet Collection SequencedCollection List Set SequencedSet SortedSet NavigableSet
 Queue Deque Map SequencedMap SortedMap NavigableMap Map$Entry AbstractMap$SimpleEntry Iterator
 ListIterator Enumeration Spliterator PrimitiveIterator$OfInt PrimitiveIterator$OfLong
 PrimitiveIterator$OfDouble Comparator
java.util.concurrent: ConcurrentHashMap CopyOnWriteArrayList ConcurrentLinkedQueue
 ConcurrentLinkedDeque ConcurrentSkipListMap ConcurrentSkipListSet CopyOnWriteArraySet
 ArrayBlockingQueue LinkedBlockingQueue LinkedBlockingDeque PriorityBlockingQueue ConcurrentMap
java.util.stream: Stream IntStream LongStream DoubleStream Collectors
java.math: BigInteger BigDecimal MathContext"""
# Its elements have an order that Java leaves open, or that is known to be another here.
LOOSE = re.compile(r"\b(ConcurrentHashMap|IdentityHashMap|WeakHashMap)\b")
OPEN_ORDER = re.compile(r"^(Set|Map)\.(of|copyOf|ofEntries)$")
# What is not called, by the start of its signature: without an answer that is the same twice, or
# without an end.
OPEN = [
    r"\w+\.(describeConstable|resolveConstantDesc|intern|parallelSort|identityHashCode)\b",
    r"\w+\.(toIdentityString|close|isParallel|parallel|parallelStream)\b",
    r"\w+\.(take|put|takeFirst|takeLast|putFirst|putLast)\((?!.*[,;])",
    r"Random\.new\(\)",
    r"Collections\.shuffle\((?!.*;)",
    r"(Math\.random|MathContext\.hashCode|Object\.hashCode)",
]
# Named in docs/plan.md (L38) as other than Java's.
NAMED = [
    r"BigInteger\.(probablePrime|new\(int;(int;)?java.util.Random|doubleValue|floatValue)\b",
    r"Random\.(nextLong\(long|nextGaussian\(double|longs\(.*;long)\b",
    r"Spliterator\.(characteristics|hasCharacteristics|estimateSize|getExactSizeIfKnown|trySplit)\b",
    r"\w*Stream\.spliterator\b",
    r"LongStream\.average\b",
    r"LinkedBlocking\w+\.(iterator|descendingIterator|stream|forEach)\b",
    r"IdentityHashMap\.(hashCode|equals)\b",
    r"(Integer|Long)\.parse\w+\(java\.lang\.CharSequence|Scanner\.new\(.*;java\.lang\.String",
    r"Arrays\.binarySearch\([^;]*;int;int\b",
    r"Character\.(is\w+IdentifierStart|highSurrogate|lowSurrogate|toCodePoint)\b",
    r"LinkedBlockingDeque\.remove\(java\.lang\.Object|\w+\.offsetByCodePoints\b|Scanner\.findInLine\b",
    r"(BitSet\.size|Scanner\.toString|Math\.IEEEremainder|String\.getBytes\(int)\b",
]
SKIP = re.compile("|".join(OPEN + NAMED))
# Equal but for the last digits.
NEAR = re.compile(
    r"^Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|exp|expm1|log|log10|log1p|pow|cbrt|hypot)$"
)
ENDLESS = re.compile(
    r"^(Stream|IntStream|LongStream|DoubleStream)\.(iterate|generate)|^Random\.(ints|longs|doubles)\((?!long)"
)
WIDE = {
    "Integer",
    "Long",
    "Math",
    "Short",
    "Byte",
    "Float",
    "Double",
    "Character",
    "Objects",
    "OptionalInt",
}


def listed(text):
    return re.sub(r"\n +", " ", text).split(" | ")


SMALL = "-1 0 1 2 3 4 5 7 9 10 16".split()
# Values by type, those of a type's edges among them.
POOLS = {
    line.partition(": ")[0]: listed(line.partition(": ")[2])
    for line in re.split(
        r"\n(?! )",
        r"""int: -1 | 0 | 1 | 2 | 3 | 4 | 5 | 7 | 9 | 10 | 16 | 31 | 32 | 33 | 64 | 100 | -17 | 255 | 65 |
 97 | 1000003 | -2147483648 | 2147483647 | 0x1F600 | 0x110000
long: -1L | 0L | 1L | 2L | 3L | 7L | 10L | 63L | 100L | -17L | 1L << 31 | 1L << 53 |
 123456789012345L | Long.MIN_VALUE | Long.MAX_VALUE
double: 0.0 | -0.0 | 1.0 | 0.5 | -0.5 | 1.5 | 2.5 | -2.5 | 0.1 | 3.14159 | 1e10 | 1e23 |
 -1e-5 | 123456.789 | 4.9e-324 | Double.MAX_VALUE | Double.NaN | Double.POSITIVE_INFINITY |
 Double.NEGATIVE_INFINITY
float: 0f | -0f | 1f | 0.5f | -1.5f | 2.5f | 0.1f | 16777217f | 1e10f | Float.MIN_VALUE |
 Float.MAX_VALUE | Float.NaN | Float.NEGATIVE_INFINITY
char: 'a' | 'b' | 'Z' | '7' | ' ' | '\n' | '_' | 'é' | 'ß' | '€' | '\ud83d' | '\ude00' | '\0'
boolean: true | false
short: (short) 0 | (short) -1 | (short) 7 | Short.MIN_VALUE | Short.MAX_VALUE
byte: (byte) 0 | (byte) -1 | (byte) 7 | (byte) 65 | Byte.MIN_VALUE | Byte.MAX_VALUE
java.lang.Integer: 5 | 3 | 9 | 1 | 2 | 7 | 4 | -3 | 0
java.lang.String: "b" | "a" | "d" | "c" | "bb" | "abc" | "B" | "" | "é"
java.math.BigInteger: BigInteger.ZERO | BigInteger.ONE | BigInteger.TWO | BigInteger.TEN |
 BigInteger.valueOf(-7) | BigInteger.valueOf(97) | BigInteger.valueOf(Long.MIN_VALUE) |
 new BigInteger("123456789012345678901234567890") |
 new BigInteger("-98765432109876543210987654321")
java.math.BigDecimal: BigDecimal.ZERO | BigDecimal.ONE | BigDecimal.TEN |
 new BigDecimal("2.50") | new BigDecimal("-0.125") | new BigDecimal("1E+5") |
 new BigDecimal("123456789.987654321") | new BigDecimal("0.000") | new BigDecimal("3")
java.math.MathContext: MathContext.DECIMAL32 | MathContext.DECIMAL64 | new MathContext(3) |
 new MathContext(2, RoundingMode.DOWN) | new MathContext(5, RoundingMode.HALF_EVEN) |
 MathContext.UNLIMITED
java.util.Locale: Locale.ROOT | Locale.US
java.nio.charset.Charset: StandardCharsets.UTF_8 | StandardCharsets.ISO_8859_1 |
 StandardCharsets.US_ASCII | StandardCharsets.UTF_16
java.util.Random: new Random(1) | new Random(42)
java.util.random.RandomGenerator: new Random(1) | new Random(42)
java.util.regex.Pattern: Pattern.compile("[a-c]+") | Pattern.compile("\\d+") |
 Pattern.compile(",")
Main.C: C.RED | C.GREEN | C.BLUE
java.lang.IllegalStateException: new IllegalStateException()""",
    )
}
TEXTS = listed(r'''"" | "a" | "abcabc" | "Hello, World" | " a b " | "  a\n    b\n  c\n" | "  x\r\n\ty  \n" |
 "été 😀ß" | "a,b;;c," | "The quick  brown fox" | "AbC" | "\t x \u2003" | "%d$" |
 "1 2.5 x 7\n-3 true\nlast" | "\\n\\t\\101"''')
NUMBERS = listed(r'''"0" | "-12" | "+7" | "3.50" | "0x1F" | "ff" | "1e5" | " 1.5 " | "2147483648" |
 "-9223372036854775808" | "1_000" | "" | "x" | "NaN" | ".5" | "1.7976931348623157e308" |
 "0.1f" | "123456789012345678901234567890.123" | "true" | "0x1.8p1" | "-"''')
PATTERNS = listed(r'''"," | "\\s+" | "[aeiou]" | "(\\w)(\\w)" | "^." | "b*" | "a|b" | "." | "" | "[^a-z ]" |
 "(?i)ABC" | "l+"''')
BOXES = {
    "int": I,
    "long": "java.lang.Long",
    "double": "java.lang.Double",
    "char": "java.lang.Character",
    "boolean": "java.lang.Boolean",
    "float": "java.lang.Float",
    "short": "java.lang.Short",
    "byte": "java.lang.Byte",
}

Type = collections.namedtuple("Type", "name args dims")
Method = collections.namedtuple("Method", "owner kind name vars params result varargs lacks")
Class = collections.namedtuple("Class", "name kind vars above lacks constants")


def named(m, args, target):
    """Whether docs/plan.md (L38) names the answer to these as other than Java's."""
    owner = short(m.owner)
    n = [int(a) if re.fullmatch(r"-?\d+", a) else None for a in args]
    low = any(x is not None and x < 0 for x in n) or any(re.match(r"-\d|Long.MIN", a) for a in args)
    if owner == "Arrays":
        ranges = [x for x in n if x is not None]
        turned = m.name in ("equals", "mismatch") and any(
            a > b for a, b in zip(ranges[::2], ranges[1::2])
        )
        empty = (
            m.name in ("fill", "sort", "stream")
            and len(n) > 2
            and n[1] is not None
            and n[1] == n[2]
        )
        return turned or empty or m.name.startswith("copyOf") and low
    if (
        m.name == "toUpperCase"
        and "ß" in (target or "")
        or m.name == "checkFromIndexSize"
        and "-2147483648" in args
    ):
        return True
    if owner == "String" and m.kind == "new" and "int[]" in map(show, m.params):
        return low or n[-1] == 0
    if owner.endswith("Stream"):
        return (
            m.name in ("limit", "skip")
            and low
            or m.name.startswith("range")
            and any("<<" in a or len(a) > 9 for a in args)
            or m.name == "iterate"
            and "null" in args[0]
        )
    if owner == "ConcurrentHashMap":
        return (
            m.kind == "new" and low or m.name in ("containsValue", "contains") and "null" in args[0]
        )
    if m.name in ("divideUnsigned", "remainderUnsigned", "scalb"):
        return args[1] in ("0", "0L", "-2147483648")
    if owner == "Character":
        return (
            m.params
            and show(m.params[0]) == "int"
            and (low or args[0] in ("0x110000", "2147483647"))
        )
    return owner.startswith("LinkedBlocking") and target in args


class NoValue(Exception):
    pass


def split(text, at):
    parts, depth, start = [], 0, 0
    for i, c in enumerate(text):
        depth += (c == "<") - (c == ">")
        if c == at and depth == 0:
            parts.append(text[start:i])
            start = i + 1
    return [*parts, text[start:]] if text else []


def parse(text):
    dims = 0
    while text.endswith("[]"):
        text, dims = text[:-2], dims + 1
    name, _, args = text.partition("<")
    return Type(name, tuple(parse(a) for a in split(args[:-1], ",")), dims)


def show(t):
    return t.name + (f"<{','.join(map(show, t.args))}>" if t.args else "") + "[]" * t.dims


def bind(t, by):
    if t.name in by:
        b = by[t.name]
        return Type(b.name, b.args, b.dims + t.dims)
    return Type(t.name, tuple(bind(a, by) for a in t.args), t.dims)


def variables(text):
    return [(v.partition(":")[0], v.partition(":")[2]) for v in split(text, ";")]


def read(java, library):
    names = [
        f"{p}.{n}"
        for l in re.sub(r"\n +", " ", CLASSES).split("\n")
        for p, ns in [l.split(": ")]
        for n in ns.split()
    ]
    with tempfile.TemporaryDirectory() as made:
        path = os.path.join(made, "Methods.java")
        with open(path, "w") as file:
            file.write(METHODS)
        out = subprocess.run(
            [f"{java}/bin/java", path, library, *names], capture_output=True, text=True
        )
    assert out.returncode == 0, out.stderr
    classes, methods, lambdas = {}, collections.defaultdict(list), {}
    for line in out.stdout.splitlines():
        kind, *f = line.split("\t")
        if kind == "C":
            classes[f[0]] = Class(
                f[0],
                f[1],
                [v for v, _ in variables(f[2])],
                [parse(a) for a in f[3].split(";") if a],
                f[4] == "lacks",
                f[5].split(";") if f[5] else [],
            )
        else:
            m = Method(
                f[0],
                f[1],
                f[2],
                variables(f[3]),
                [parse(p) for p in split(f[4], ";")],
                parse(f[5]),
                f[6] != "",
                f[7] != "",
            )
            if m.kind == "lambda":
                lambdas[m.owner] = m
            else:
                methods[m.owner].append(m)
    return classes, methods, lambdas


def short(name):
    """A name as the programs, which import its package, write it: `Map.Entry<Integer,String>`."""
    return re.sub(r"\b(?:[a-z]+\.)+(?=[A-Z])|\bMain\.", "", name)


def signature(m):
    return (
        f"{short(m.owner)}.{'new' if m.kind == 'new' else m.name}({';'.join(map(show, m.params))})"
    )


class Program:
    def __init__(self, world, r, number, owner):
        self.classes, self.methods, self.lambdas, self.calls = world
        self.r, self.number, self.owner = r, number, owner
        self.live, self.steps, self.spent, self.inside, self.loose = (
            [],
            [],
            set(),
            False,
            bool(LOOSE.search(owner)),
        )
        self.element, self.sorting = r.choice([I, I, S]), False
        self.wide = short(owner) in WIDE

    # Values

    def above(self, t):
        c = self.classes.get(t.name)
        if not c or t.dims:
            return [t]
        by = dict(zip(c.vars, t.args))
        return [t, *(bind(a, by) for a in c.above)]

    def existing(self, t):
        return [
            n
            for n, k in self.live
            if n not in self.spent
            and not (self.inside and "Stream" in t.name)
            and any(
                a.name == t.name and a.args == t.args and a.dims == t.dims for a in self.above(k)
            )
        ]

    def value(self, t, depth=2, use=""):
        r = self.r
        if t.name == "?" or t.name == O and not t.dims:
            return r.choice([*POOLS[self.element], *POOLS[I][:3], '"a"', "null"])
        if t.dims:
            return self.array(t, depth)
        if t.name == "int" and use == "radix":
            return r.choice(["2", "8", "10", "16", "36"])
        if t.name == "int" and not self.wide:
            return r.choice(SMALL)
        if t.name == S and use:
            pool = {"text": TEXTS, "number": NUMBERS, "pattern": PATTERNS}[use]
            return r.choice(pool)
        if t.name in POOLS:
            return (
                "null"
                if t.name not in BOXES
                and "Locale" not in t.name
                and "Concurrent" not in self.owner
                and "Blocking" not in self.owner
                and r.random() < 0.04
                else r.choice(POOLS[t.name])
            )
        box = {b: p for p, b in BOXES.items()}.get(t.name)
        if box:
            return f"({box}) {r.choice(POOLS[box])}"
        if t.name in ("java.lang.CharSequence", "java.lang.Comparable"):
            return r.choice(
                [r.choice(TEXTS), 'new StringBuilder("ab")']
                if t.name.endswith("Sequence")
                else POOLS[self.element]
            )
        if t.name in ("java.lang.Readable", "java.io.InputStream"):
            text = r.choice(TEXTS[10:] + NUMBERS)
            return (
                f"new java.io.StringReader({text})"
                if t.name.endswith("Readable")
                else f"new java.io.ByteArrayInputStream({text}.getBytes())"
            )
        if t.name == "java.lang.StringBuilder":
            return f"new StringBuilder({r.choice(TEXTS)})"
        if t.name == "java.lang.Class":
            return f"{short(t.args[0].name if t.args else I)}.class"
        if t.name == "java.lang.Number":
            return r.choice(POOLS[I] + POOLS["double"])
        names = self.existing(t)
        if names and r.random() < 0.6:
            name = r.choice(names)
            if "Stream" in t.name:
                self.spent.add(name)
                return f"Objects.requireNonNull({name})"
            return name
        c = self.classes.get(t.name)
        if c and c.kind == "enum" and c.constants:
            return f"{short(t.name)}.{r.choice(c.constants)}"
        if t.name == "java.util.Comparator":
            return self.comparator(t)
        if t.name == "java.util.stream.Collector":
            return self.collector(t.args[0], depth)
        if t.name in self.lambdas and t.name not in self.methods and t.name != "java.lang.Iterable":
            return self.function(t, depth)
        return self.made(t, depth)

    def some(self, t, least=0, most=4, distinct=False):
        n = self.r.randint(least, most)
        if distinct and t.name in POOLS:
            return self.r.sample(POOLS[t.name], min(n, len(POOLS[t.name])))
        return [v for v in (self.value(t, 0) for _ in range(n)) if v != "null"]

    def array(self, t, depth):
        inner = Type(t.name, t.args, t.dims - 1)
        if inner.args or inner.dims > 1:
            raise NoValue(show(t))
        if t.name not in BOXES and self.r.random() < 0.3:
            return f"new {short(t.name)}[{self.r.choice('0025')}]"
        values = [self.value(inner, depth - 1) for _ in range(self.r.randint(0, 6))]
        if t.dims == 1 and self.r.random() < 0.95:
            values = [v for v in values if v != "null"]
        return f"new {short(t.name)}{'[]' * t.dims} {{{', '.join(values)}}}"

    def comparator(self, t):
        e = t.args[0]
        if e.name not in (I, S):
            return "(a, b) -> h(a) - h(b)"
        return self.r.choices(
            [
                "null"
                if self.sorting
                else "Comparator.nullsFirst(Comparator.<%s>naturalOrder())" % short(e.name),
                f"Comparator.<{short(e.name)}>naturalOrder()",
                f"Comparator.<{short(e.name)}>reverseOrder()",
                "(a, b) -> Integer.compare(a.hashCode() % 3, b.hashCode() % 3)",
            ],
            [1, 3, 5, 3],
        )[0]

    def function(self, t, depth):
        m = self.lambdas[t.name]
        by = dict(zip(self.classes[t.name].vars, t.args))
        params = list(zip("abcd", (bind(p, by) for p in m.params)))
        result = bind(m.result, by)
        head = f"({', '.join(n for n, _ in params)}) -> "
        inside, self.inside = self.inside, True
        body = self.body(result, params, depth)
        self.inside = inside
        return head + body

    def body(self, result, params, depth):
        r = self.r
        if result.name == "void":
            for n, p in params:
                if p.name in self.lambdas and p.name not in self.methods:
                    inner = self.lambdas[p.name]
                    by = dict(zip(self.classes[p.name].vars, p.args))
                    args = ", ".join(self.value(bind(q, by), 0) for q in inner.params)
                    return f"{n}.{inner.name}({args})"
            if depth > 0 and self.live and r.random() < 0.25:
                name, kind = self.live[0]
                changes = [
                    m
                    for m in self.methods.get(kind.name, [])
                    if "Iterator" not in kind.name
                    and m.name
                    in ("add", "remove", "put", "clear", "push", "poll", "addFirst", "removeLast")
                    and not m.lacks
                ]
                if changes:
                    change = self.call(r.choice(changes), name, kind, 0)[0]
                    return f"{{ if (count++ == {r.choice('012')}) {change}; }}"
            return f"note({', '.join(n for n, _ in params)})"
        if not params:
            return self.value(result, depth - 1)
        n, p = r.choice(params)
        number = p.name in ("int", "long", "double") and not p.dims
        if result == Type("boolean", (), 0):
            return r.choice(
                [f"{n} % 3 == 0", f"{n} > 2", "true", "false"]
                if number
                else [f"h({n}) % 2 == 0", f"h({n}) % 3 != 1", f"{n} != null", "true", "false"]
            )
        if result.dims == 1 and p.name == "int":
            return f"new {short(result.name)}[{n}]"
        same = [m for m, q in params if q == result]
        if same and r.random() < 0.5:
            return r.choice(same)
        if result.name in ("int", "long", "double"):
            return r.choice(
                [f"({result.name}) {n} + 1", f"({result.name}) -{n}"]
                if number
                else [f"h({n})", f"{n}.toString().length()"]
            )
        if result.name == I:
            return f"(int) {n} % 5" if number else f"h({n}) % 7"
        if result.name in (S, O):
            return r.choice(['"x" + ' + n, f"String.valueOf({n})"])
        return self.value(result, depth - 1)

    def collector(self, element, depth):
        free = {"A": Type("?", (), 0)}
        options = [
            m
            for m in self.methods["java.util.stream.Collectors"]
            if not m.lacks
            and (depth > 0 or not any(p.name.endswith("Collector") for p in m.params))
        ]
        m = self.pick(options)
        for v, bound in m.vars:
            b = parse(split(bound, "&")[0])
            free[v] = element if v == "T" else Type(self.r.choice([I, S]), (), 0)
            if b.name in ("java.util.Map", "java.util.Collection"):
                free[v] = b
        inner = [p.args[2].name for p in m.params if p.name.endswith("Collector")]
        for v in inner:
            free[v] = Type(O, (), 0)
        if m.name == "filtering":
            free["T"] = element
        args = []
        for p in m.params:
            q = bind(p, free)
            if q.name == "java.util.function.Supplier" and q.args[0].name == "java.util.Map":
                args.append(self.r.choice(["TreeMap::new", "HashMap::new", "LinkedHashMap::new"]))
            elif (
                q.name == "java.util.function.Supplier" and q.args[0].name == "java.util.Collection"
            ):
                args.append(
                    self.r.choice(
                        [
                            "TreeSet::new",
                            "ArrayList::new",
                            "LinkedHashSet::new",
                            "ArrayDeque::new",
                            "PriorityQueue::new",
                            "java.util.concurrent.CopyOnWriteArrayList::new",
                        ]
                    )
                )
            else:
                args.append(self.value(q, depth - 1, "text"))
        self.used.append(m)
        text = f"Collectors.{m.name}({', '.join(args)})"
        kind = re.search("Unmodifiable(Set|Map)", m.name)
        return f"Collectors.collectingAndThen({text}, Tree{kind[1]}::new)" if kind else text

    def made(self, t, depth):
        r, name = self.r, short(t.name)
        t = Type(
            t.name, tuple(Type(self.element, (), 0) if a.name in ("?", O) else a for a in t.args), 0
        )
        if name == "Map" or any(short(a.name) == "Map" for a in self.above(t)):
            map_ = next(a for a in self.above(t) if short(a.name) == "Map")
            keys = self.some(map_.args[0], 0, 5, True)
            pairs = [x for k in keys for x in (k, self.value(map_.args[1], 0))]
            pairs = (
                ["0" if x == "null" else x for x in pairs]
                if map_.args[1].name == I
                else ['"z"' if x == "null" else x for x in pairs]
            )
            of = f"Map.<{short(show(map_.args[0]))}, {short(show(map_.args[1]))}>of"
            made = f"new TreeMap<>({of}({', '.join(pairs)}))"
            kinds = [c for c in self.concrete(t) if "Enum" not in c]
            if map_.args[0].name == "Main.C":
                return "new EnumMap<>(C.class)"
            if not kinds:
                raise NoValue(show(t))
            kind = r.choice(kinds)
            return made if kind == "TreeMap" else f"new {kind}<>({made})"
        if any(short(a.name) == "Collection" for a in self.above(t)):
            e = next(a for a in self.above(t) if short(a.name) == "Collection").args[0]
            if e.name == "Main.C":
                return "EnumSet.of(C.BLUE, C.RED)"
            made = f"List.<{short(show(e))}>of({', '.join(self.some(e, 0, 5))})"
            kinds = [
                k
                for k in self.concrete(t)
                if k not in ("EnumSet", "ArrayBlockingQueue")
                and (not k.startswith("LinkedBlocking") or k == name)
            ]
            if not kinds:
                raise NoValue(show(t))
            if name in ("Collection", "List", "SequencedCollection") and r.random() < 0.4:
                return r.choice(
                    [
                        made,
                        f"Collections.unmodifiableList({made})",
                        made.replace("List.", "Arrays.").replace(">of(", ">asList("),
                    ]
                )
            return f"new {r.choice(kinds)}<>({made})"
        if name == "Iterable":
            return self.made(Type("java.util.List", t.args, 0), depth)
        if name in ("Iterator", "ListIterator", "Spliterator", "Stream"):
            how = {
                "Iterator": "iterator()",
                "ListIterator": "listIterator()",
                "Spliterator": "spliterator()",
                "Stream": "stream()",
            }[name]
            return f"{self.made(Type('java.util.List', t.args, 0), depth)}.{how}"
        if name in ("IntStream", "LongStream", "DoubleStream"):
            p = name.replace("Stream", "").lower()
            return f"{name}.of({', '.join(self.value(Type(p, (), 0)) for _ in range(r.randint(0, 5)))})"
        if name in (
            "PrimitiveIterator.OfInt",
            "PrimitiveIterator.OfLong",
            "PrimitiveIterator.OfDouble",
        ):
            return (
                self.made(Type(f"java.util.stream.{name[20:]}Stream", (), 0), depth) + ".iterator()"
            )
        if name == "Map.Entry":
            return f"Map.entry({self.value(t.args[0], 0)}, {self.value(t.args[1], 0)})"
        if name == "Optional":
            return f"Optional.ofNullable({self.value(t.args[0], 0)})"
        if name in ("OptionalInt", "OptionalLong", "OptionalDouble"):
            return r.choice(
                [f"{name}.empty()", f"{name}.of({self.value(Type(name[8:].lower(), (), 0))})"]
            )
        if name == "BitSet":
            return "BitSet.valueOf(new long[] {%d})" % r.randint(0, 99)
        if name == "StringJoiner":
            return 'new StringJoiner("-").add("q")'
        if name.endswith("SummaryStatistics"):
            return f"{name.replace('SummaryStatistics', 'Stream')}.of(1, 5).summaryStatistics()"
        raise NoValue(show(t))

    def concrete(self, t):
        """The classes that can be made for a type, from a collection or a map."""
        return [
            short(n)
            for n, ms in self.methods.items()
            if not self.classes[n].lacks
            and any(
                m.kind == "new"
                and not m.lacks
                and [p.name for p in m.params] in (["java.util.Collection"], ["java.util.Map"])
                for m in ms
            )
            and (n == t.name or any(a.name == t.name for a in self.classes[n].above))
        ]

    # Calls

    def pick(self, methods):
        return min(
            self.r.sample(methods, min(4, len(methods))), key=lambda m: self.calls[signature(m)]
        )

    def call(self, m, target, t, depth=2):
        for _ in range(20):
            used, spent = list(self.used), set(self.spent)
            self.sorting = m.name == "sort" or m.kind == "new"
            text, result, args = self.attempt(m, target, t, depth)
            if not named(m, args, target):
                return text, result
            self.used, self.spent = used, spent
        raise NoValue("named")

    def attempt(self, m, target, t, depth):
        """A call and the type of its result."""
        r = self.r
        if m.kind == "new":
            t = Type(m.owner, self.arguments(m.owner), 0)
        by = dict(zip(self.classes[m.owner].vars, t.args)) if t else {}
        witness = []
        for v, bound in m.vars:
            fits = [k.args for _, k in self.live if k.args]
            first = r.choice(fits)[0] if fits and r.random() < 0.7 else Type(self.element, (), 0)
            by[v] = (
                Type("Main.C", (), 0)
                if "Enum<" in bound
                else Type("java.lang.IllegalStateException", (), 0)
                if "Throwable" in bound
                else first
                if first.name in (I, S)
                else Type(self.element, (), 0)
            )
            witness.append(short(by[v].name))
        if m.name == "toArray" and m.vars and t and t.args:
            by[m.vars[0][0]] = t.args[0]
            witness = [short(show(t.args[0]))]
        use = "text"
        if short(m.owner) in (
            "Integer",
            "Long",
            "Double",
            "Float",
            "Short",
            "Byte",
            "Boolean",
            "BigInteger",
            "BigDecimal",
            "MathContext",
        ):
            use = "number"
        args = []
        for i, p in enumerate(m.params):
            q = bind(p, by)
            if m.varargs and i == len(m.params) - 1 and m.name not in ("format", "formatted"):
                args += [
                    self.value(Type(q.name, q.args, q.dims - 1), depth, use)
                    for _ in range(r.randint(0, 4))
                ]
            elif q.name == S and not q.dims:
                pattern = i == 0 and m.name in (
                    "split",
                    "replaceAll",
                    "replaceFirst",
                    "matches",
                    "splitWithDelimiters",
                    "hasNext",
                    "next",
                    "useDelimiter",
                    "findInLine",
                    "skip",
                )
                args.append(self.value(q, depth, "pattern" if pattern else use))
            else:
                radix = (
                    short(m.owner) in ("Integer", "Long", "Short", "Byte", "BigInteger", "Scanner")
                    and i == len(m.params) - 1
                    and re.search("parse|valueOf|toString|toUnsignedString|new|[nN]ext", m.name)
                )
                arg = self.value(q, depth, "radix" if radix else use)
                args.append(
                    f"({short(show(q))}) {arg}"
                    if "->" in arg[:20] and arg[0] == "(" or arg == "null"
                    else arg
                )
        if m.name in ("format", "formatted"):
            spec, arg = self.format()
            target, args = (
                (spec, [arg]) if m.name == "formatted" else (target, [*args[:-2], spec, arg])
            )
        if any(p.name == "java.util.stream.Collector" for p in m.params):
            witness, by = [], {**by, "R": Type(O, (), 0)}
        w = f"<{', '.join(witness)}>" if witness and m.kind != "new" else ""
        text = {
            "new": f"new {short(show(t)) if t else ''}({{}})",
            "static": f"{short(m.owner)}.{w}{m.name}({{}})",
            "call": f"{target}.{w}{m.name}({{}})",
        }[m.kind].replace("{}", ", ".join(args))
        if ENDLESS.search(signature(m)):
            text += ".limit(6)"
        self.used.append(m)
        result = bind(m.result, by)
        if m.kind == "new":
            result = t
        if NEAR.search(f"{short(m.owner)}.{m.name}"):
            text = f"near({text})"
        return text, result, args

    def arguments(self, name):
        """The type arguments of what is made: of its elements, or of keys and values."""
        n = len(self.classes[name].vars)
        first = Type("Main.C" if name.endswith("EnumMap") else self.element, (), 0)
        return (first, Type(self.r.choice([I, S]), (), 0))[:n]

    def format(self):
        r = self.r
        letter = r.choice("dddxXofffsScb")
        flags = "".join(
            f for f in ("-+ 0,(#" if letter in "xXo" else "-+ 0,(") if r.random() < 0.18
        )
        width = str(r.choice([1, 5, 8, 12])) if r.random() < 0.6 or re.search("[-0]", flags) else ""
        dot = (
            f".{r.choice([0, 1, 2, 3, 5])}" if r.random() < (0.7 if letter == "f" else 0.1) else ""
        )
        pool = {
            "d": POOLS["int"] + POOLS["long"] + POOLS["java.math.BigInteger"],
            "x": POOLS["int"] + POOLS["long"],
            "f": POOLS["double"] + POOLS["float"] + POOLS["java.math.BigDecimal"],
            "c": POOLS["char"] + ["65"],
            "s": TEXTS + POOLS["int"] + ["List.of(1, 2)"],
            "b": ["true", '"x"'],
        }
        pool = pool.get({"X": "x", "o": "x", "S": "s"}.get(letter, letter))
        arg = r.choice(pool if r.random() < 0.95 else POOLS["int"] + TEXTS + ["null"])
        return f'"[%{flags}{width}{dot}{letter}]"', arg

    # Steps

    def step(self, m, target=None, t=None):
        self.used = []
        name = f"{short(m.owner)}.{'new' if m.kind == 'new' else m.name}"
        try:
            text, result = self.call(m, target, t)
        except NoValue as e:
            self.missing[signature(m)] = str(e)
            return None
        if OPEN_ORDER.search(name):
            self.loose = True
        return self.add(name, text, result)

    def add(self, name, text, result, used=None):
        known = (
            result.name in self.methods
            and not result.dims
            and all(a.name in (I, S, "Main.C") or a.name in self.methods for a in result.args)
            and (result.args or not self.classes[result.name].vars)
        )
        basic = result.name in BOXES or result.name in BOXES.values() or result.name in (S,)
        if result.name == "void":
            text = f'{{ {text}; return "void"; }}'
        elif (
            known
            and not basic
            and not re.search("omparator$", name.rpartition(".")[2])
            and not (self.loose and re.search("Iterator|Stream|Enumeration", result.name))
        ):
            field = f"v{len(self.live)}"
            self.live.append((field, result))
            text = f"{field} = {text}"
            if field == "v0":
                text = f"main = {text}"
        self.loose = self.loose or bool(LOOSE.search(text))
        self.spent |= {
            n for n, t in self.live if "Stream" in t.name and re.search(rf"\b{n}\b(?! =)", text)
        }
        self.steps.append((name, text, used if used is not None else list(self.used)))
        return True

    def walk(self, name, t):
        """A walk that changes what it walks over."""
        r = self.r
        if short(t.name).startswith("LinkedBlocking"):  # named too
            return None
        changes = [
            m
            for m in self.methods[t.name]
            if not m.lacks
            and m.kind == "call"
            and re.fullmatch(
                "add|remove|put|clear|push|poll|pop|addFirst|removeFirst|removeLast|set|removeIf|addAll|sort|replaceAll|merge",
                m.name,
            )
        ]
        view = (
            r.choice([".entrySet()", ".keySet()", ".values()"])
            if any(short(a.name) == "Map" for a in self.above(t))
            else ""
        )
        self.used = []
        if r.random() < 0.4:
            back = (
                ".descendingIterator()"
                if short(t.name) in ("ArrayDeque", "LinkedList", "TreeSet", "Deque", "NavigableSet")
                and r.random() < 0.4
                else ".iterator()"
            )
            text = (
                f"for (var it = {name}{view}{back}; it.hasNext() && count++ < 40;) "
                f"{{ var x = it.next(); note(x); if (h(x) % {r.choice('23')} == 0) it.remove(); }}"
            )
        elif changes:
            change = self.call(self.pick(changes), name, t, 1)[0]
            text = (
                f"for (var x : {name}{view}) {{ note(x); "
                f"if (count++ == {r.choice('0123')}) {change}; if (count > 40) break; }}"
            )
        else:
            return None
        return self.add(
            f"{short(t.name)} walked", f'{text} return "walked"', Type("void", (), 0)
        ) and self.steps.__setitem__(
            -1, (f"{short(t.name)} walked", f'{{ {text} return "walked"; }}', list(self.used))
        )

    def usable(self, m):
        if m.lacks or SKIP.match(signature(m)) or signature(m) in self.missing:
            return False
        return not (
            self.loose
            and re.match(
                r"forEach|search|reduce|iterator|spliterator|stream|elements|keys$|listIterator|poll|remove(First|Last)|toArray",
                m.name,
            )
            and not m.params == []
            or self.loose
            and m.name == "toString"
        )

    def write(self, missing):
        r, self.missing = self.r, missing
        own = self.methods[self.owner]
        makers = [m for m in own if m.kind == "new" and self.usable(m)] or [
            m for m in own if m.kind == "static" and m.result.name == self.owner and self.usable(m)
        ]
        t = None
        if makers:
            for _ in range(8):
                if self.step(self.pick(makers)) and self.live:
                    break
        elif (
            not any(m.kind == "static" for m in own)
            or self.classes[self.owner].kind == "interface"
            and r.random() < 0.8
        ):
            args = self.arguments(self.owner)
            self.used = []
            try:
                self.add(
                    f"{short(self.owner)} made",
                    self.made(Type(self.owner, args, 0), 1),
                    Type(self.owner, args, 0),
                )
            except NoValue as e:
                missing[self.owner] = str(e)
        if self.owner == "java.util.Comparator":
            t = Type(self.owner, (Type(self.element, (), 0),), 0)
            self.add("Comparator made", self.comparator(t), t, [])
        if self.owner == "java.util.stream.Collectors":
            for _ in range(10):
                stream, self.used = (
                    Type("java.util.stream.Stream", (Type(r.choice([I, S]), (), 0),), 0),
                    [],
                )
                text = f"{self.made(stream, 1)}.collect({self.collector(stream.args[0], 2)})"
                self.add(f"Collectors.{self.used[-1].name}", text, Type(O, (), 0))
            return
        values = self.owner in (S, *BOXES.values())
        for _ in range(r.randint(8, 14)):
            k = r.random()
            if values and k < 0.7:
                options = [m for m in own if m.kind == "call" and self.usable(m)]
                target = (
                    r.choice(TEXTS + NUMBERS[:3])
                    if self.owner == S
                    else self.value(Type(self.owner, (), 0), 0)
                )
                self.step(
                    self.pick(options),
                    target if self.owner == S else f"({short(self.owner)}) ({target})".join("()"),
                    Type(self.owner, (), 0),
                )
                continue
            alive = [(n, t) for n, t in self.live if n not in self.spent]
            if alive and k < 0.88:
                n, t = alive[0] if r.random() < 0.6 else r.choice(alive)
                if k < 0.1 and any(short(a.name) in ("Collection", "Map") for a in self.above(t)):
                    if not self.loose:
                        self.walk(n, t)
                    continue
                options = [
                    m
                    for m in self.methods[t.name]
                    if m.kind == "call"
                    and self.usable(m)
                    and not (
                        m.name == "hashCode"
                        and (
                            "Main.C" in show(t)
                            or t.args
                            and not any(
                                short(a.name) in ("List", "Set", "Map", "Map.Entry", "Optional")
                                for a in self.above(t)
                            )
                        )
                    )
                ]
                if options:
                    self.step(self.pick(options), n, t)
            else:
                if alive and r.random() < 0.7:  # across the two libraries
                    names = {a.name for _, t in alive for a in self.above(t)}
                    options = [
                        m
                        for ms in self.methods.values()
                        for m in ms
                        if m.kind in ("static", "new")
                        and any(p.name in names for p in m.params)
                        and self.usable(m)
                    ]
                else:
                    options = [m for m in own if m.kind == "static" and self.usable(m)]
                if options:
                    self.step(self.pick(options))

    def lines(self):
        fields = "".join(f" {short(show(t))} {n};" for n, t in self.live)
        loose = "true" if self.loose else "false"
        head = (
            f"  static class P{self.number} extends Program {{{fields} "
            f"P{self.number}() {{ super({self.number}, {loose}); }} void run() {{"
        )
        return [
            head,
            *(f' s({n}, "{name}", () -> {text});' for n, (name, text, _) in enumerate(self.steps)),
            " } }",
        ]


# The start of each file: a program's steps, each printed with what it gave.
HEAD = r"""import java.io.UnsupportedEncodingException;
import java.math.*;
import java.nio.charset.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import java.util.regex.*;
import java.util.stream.*;

public class Main {
  enum C {
    RED,
    GREEN,
    BLUE
  }

  interface Step {
    Object run() throws Throwable;
  }

  /** One program: each step prints what it gave and what the first object then is. */
  abstract static class Program {
    int h(Object o) {
      return o == null
          ? 0
          : o instanceof Number || o instanceof String ? o.hashCode() : show(o).hashCode();
    }

    final int number;
    final boolean loose;
    Object main;
    int count;
    final List<String> notes = new ArrayList<>();

    Program(int number, boolean loose) {
      this.number = number;
      this.loose = loose;
    }

    void note(Object... values) {
      if (!loose && notes.size() < 40) for (var v : values) notes.add(show(v));
    }

    void s(int step, String name, Step code) {
      notes.clear();
      count = 0;
      String text;
      try {
        text = show(code.run());
      } catch (Throwable e) {
        text = "! " + kind(e);
      }
      String after;
      try {
        after = show(main);
      } catch (Throwable e) {
        after = "! " + kind(e);
      }
      System.out.println(
          number
              + "/"
              + step
              + " "
              + name
              + " = "
              + text
              + (notes.isEmpty() ? "" : " " + notes)
              + " | "
              + after);
    }

    String show(Object o) {
      switch (o) {
        case null:
          return "null";
        case Character c:
          return "'" + (int) c;
        case CharSequence s:
          return quoted(s.toString());
        case Double d:
          return d + "d";
        case Float f:
          return f + "f";
        case Long l:
          return l + "L";
        case Number n:
          return n.toString();
        case Boolean b:
          return b.toString();
        case Map<?, ?> m:
          {
            var parts = new ArrayList<String>();
            for (var e : m.entrySet()) {
              parts.add(show(e.getKey()) + "=" + show(e.getValue()));
              if (parts.size() > 40) break;
            }
            if (loose || m instanceof ConcurrentHashMap) Collections.sort(parts);
            return "{" + String.join(", ", parts) + "}";
          }
        case Collection<?> c:
          {
            var parts = new ArrayList<String>();
            for (var e : c) {
              parts.add(show(e));
              if (parts.size() > 40) break;
            }
            if (loose) Collections.sort(parts);
            return "[" + String.join(", ", parts) + "]";
          }
        case Map.Entry<?, ?> e:
          return show(e.getKey()) + "=" + show(e.getValue());
        case Object[] a:
          {
            var parts = new ArrayList<String>();
            for (var e : a) parts.add(show(e));
            if (loose) Collections.sort(parts);
            return parts.toString();
          }
        case int[] a:
          return Arrays.toString(a);
        case long[] a:
          return Arrays.toString(a);
        case double[] a:
          return Arrays.toString(a);
        case float[] a:
          return Arrays.toString(a);
        case char[] a:
          return quoted(new String(a));
        case byte[] a:
          return Arrays.toString(a);
        case short[] a:
          return Arrays.toString(a);
        case boolean[] a:
          return Arrays.toString(a);
        case Comparator<?> c:
          return "-";
        case Enum<?> e:
          return e.name();
        case Optional<?> x:
          return "Optional " + show(x.orElse(null));
        case OptionalInt x:
          return x.toString();
        case OptionalLong x:
          return x.toString();
        case OptionalDouble x:
          return x.toString();
        case BitSet x:
          return x.toString();
        case MathContext x:
          return x.toString();
        case StringJoiner x:
          return quoted(x.toString());
        case IntSummaryStatistics x:
          return x.toString();
        case LongSummaryStatistics x:
          return x.toString();
        case DoubleSummaryStatistics x:
          return x.toString();
        default:
          return "-";
      }
    }

    /** An exception's class; the kinds of a wrong place, and of no such charset, count as one. */
    static String kind(Throwable e) {
      return e instanceof IndexOutOfBoundsException
          ? "an index"
          : e instanceof UnsupportedEncodingException
                  || e instanceof IllegalCharsetNameException
                  || e instanceof UnsupportedCharsetException
              ? "a charset"
              : e.getClass().getName();
    }

    static double near(double x) {
      return x == 0 || Double.isNaN(x) || Double.isInfinite(x)
          ? x
          : new BigDecimal(x).round(new MathContext(12)).doubleValue();
    }

    static String quoted(String s) {
      var b = new StringBuilder("\"");
      for (int i = 0; i < s.length() && i < 400; i++) {
        char c = s.charAt(i);
        if (c < ' ' || c > '~') b.append("\\").append((int) c).append(";");
        else b.append(c);
      }
      return b.append('"').toString();
    }

    abstract void run() throws Throwable;
  }
"""

# Prints the classes, their public methods, and which of them a library lacks.
METHODS = r"""import java.io.*;
import java.lang.classfile.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;
import java.util.zip.*;

public class Methods {
  static final Map<String, ClassModel> library = new HashMap<>();
  static final Set<Class<?>> seen = new LinkedHashSet<>();

  static String text(Type t, Map<TypeVariable<?>, Type> bound) {
    return switch (t) {
      case Class<?> c when c.isArray() -> text(c.getComponentType(), bound) + "[]";
      case Class<?> c -> {
        seen.add(c);
        yield c.getCanonicalName();
      }
      case GenericArrayType a -> text(a.getGenericComponentType(), bound) + "[]";
      case ParameterizedType p -> {
        seen.add((Class<?>) p.getRawType());
        yield ((Class<?>) p.getRawType()).getCanonicalName()
            + Stream.of(p.getActualTypeArguments())
                .map(x -> text(x, bound))
                .collect(Collectors.joining(",", "<", ">"));
      }
      case WildcardType w ->
          w.getLowerBounds().length > 0
              ? text(w.getLowerBounds()[0], bound)
              : w.getUpperBounds()[0] == Object.class ? "?" : text(w.getUpperBounds()[0], bound);
      case TypeVariable<?> v -> bound.containsKey(v) ? text(bound.get(v), bound) : v.getName();
      default -> throw new IllegalStateException();
    };
  }

  /** The type variables of all the types above `c`, by its own. */
  static void above(Class<?> c, Map<TypeVariable<?>, Type> bound, Set<String> names) {
    for (Type t :
        Stream.concat(
                Stream.ofNullable(c.getGenericSuperclass()), Stream.of(c.getGenericInterfaces()))
            .toList()) {
      var raw = (Class<?>) (t instanceof ParameterizedType p ? p.getRawType() : t);
      if (t instanceof ParameterizedType p)
        for (int i = 0; i < raw.getTypeParameters().length; i++)
          bound.putIfAbsent(raw.getTypeParameters()[i], p.getActualTypeArguments()[i]);
      names.add(text(t, bound));
      above(raw, bound, names);
    }
  }

  static boolean lacks(String owner, String name, String parameters) {
    if (owner == null) return true;
    var model = library.get(owner);
    if (model == null) return true;
    for (var m : model.methods())
      if (m.methodName().equalsString(name) && m.methodType().equalsString(parameters))
        return false;
    if (name.equals("<init>")) return true;
    if (!lacks(
        model
            .superclass()
            .map(x -> x.asInternalName())
            .orElse(owner.equals("java/lang/Object") ? null : "java/lang/Object"),
        name,
        parameters)) return false;
    return model.interfaces().stream().allMatch(i -> lacks(i.asInternalName(), name, parameters));
  }

  static String variables(GenericDeclaration d) {
    return Stream.of(d.getTypeParameters())
        .map(v ->
            v.getName()
                + ":"
                + Stream.of(v.getBounds())
                    .map(b -> text(b, Map.of()))
                    .collect(Collectors.joining("&")))
        .collect(Collectors.joining(";"));
  }

  static void method(
      Class<?> c,
      Executable m,
      String name,
      String kind,
      Type result,
      Map<TypeVariable<?>, Type> bound) {
    var descriptor =
        Stream.of(m.getParameterTypes())
                .map(Class::descriptorString)
                .collect(Collectors.joining("", "(", ")"))
            + (m instanceof Method x ? x.getReturnType().descriptorString() : "V");
    System.out.println(
        String.join(
            "\t",
            "M",
            c.getCanonicalName(),
            kind,
            name,
            variables(m),
            Stream.of(m.getGenericParameterTypes())
                .map(t -> text(t, bound))
                .collect(Collectors.joining(";")),
            text(result, bound),
            m.isVarArgs() ? "varargs" : "",
            lacks(c.getName().replace('.', '/'), kind.equals("new") ? "<init>" : name, descriptor)
                ? "lacks"
                : ""));
  }

  public static void main(String[] args) throws Exception {
    try (var in =
        new DataInputStream(new GZIPInputStream(Files.newInputStream(Path.of(args[0]))))) {
      for (int high = in.read(); high >= 0; high = in.read()) {
        var path = new String(in.readNBytes(high << 8 | in.read()));
        var data = in.readNBytes(in.readInt());
        if (path.endsWith(".class"))
          library.put(path.replace(".class", ""), ClassFile.of().parse(data));
      }
    }
    for (int i = 1; i < args.length; i++) seen.add(Class.forName(args[i]));
    var all = new ArrayDeque<>(seen);
    var done = new HashSet<Class<?>>();
    var swept = new HashSet<>(seen);
    while (!all.isEmpty()) {
      var c = all.remove();
      if (!done.add(c) || c.isPrimitive()) continue;
      var bound = new HashMap<TypeVariable<?>, Type>();
      var names = new LinkedHashSet<String>();
      above(c, bound, names);
      var kind =
          c.isEnum()
              ? "enum"
              : c.isInterface()
                  ? "interface"
                  : Modifier.isAbstract(c.getModifiers()) ? "abstract" : "class";
      System.out.println(
          String.join(
              "\t",
              "C",
              c.getCanonicalName(),
              kind,
              variables(c),
              String.join(";", names),
              library.containsKey(c.getName().replace('.', '/')) ? "" : "lacks",
              c.isEnum()
                  ? Stream.of(c.getEnumConstants())
                      .map(e -> ((Enum<?>) e).name())
                      .collect(Collectors.joining(";"))
                  : ""));
      if (c.isInterface()) {
        var single =
            Stream.of(c.getMethods())
                .filter(m ->
                    Modifier.isAbstract(m.getModifiers())
                        && !(m.getDeclaringClass() == Comparator.class
                            && m.getName().equals("equals")))
                .toList();
        if (single.size() == 1)
          method(
              c,
              single.get(0),
              single.get(0).getName(),
              "lambda",
              single.get(0).getGenericReturnType(),
              bound);
      }
      if (swept.contains(c)) {
        if (!Modifier.isAbstract(c.getModifiers()))
          for (var m : c.getConstructors()) method(c, m, c.getSimpleName(), "new", c, bound);
        var methods =
            Stream.of(c.getMethods())
                .filter(m -> !m.isBridge() && m.getDeclaringClass() != Object.class)
                .sorted(Comparator.comparing(Method::toGenericString))
                .toList();
        for (var m : methods)
          method(
              c,
              m,
              m.getName(),
              Modifier.isStatic(m.getModifiers()) ? "static" : "call",
              m.getGenericReturnType(),
              bound);
      }
      for (var x : seen) if (!done.contains(x)) all.add(x);
    }
  }
}
"""


def main(jdk, library, out, first, count):
    classes, methods, lambdas = read(jdk, library)
    calls, missing = collections.Counter(), {}
    os.makedirs(out, exist_ok=True)
    work = tempfile.TemporaryDirectory()
    owners = [c for c in methods if not classes[c].lacks for _ in range(1 + len(methods[c]) // 60)]
    random.Random(7).shuffle(owners)
    for seed in range(first, first + count):
        r = random.Random(seed)
        programs = []
        for number in range(40):
            p = Program(
                (classes, methods, lambdas, calls),
                random.Random(r.random()),
                number,
                owners[(seed * 40 + number) % len(owners)],
            )
            p.write(missing)
            for _, _, used in p.steps:
                calls.update(signature(m) for m in used)
            programs.append(p)
        dropped = 0
        while True:
            parts, at = [HEAD.rstrip("\n")], {}
            line = HEAD.count("\n")
            for p in programs:
                for i, text in enumerate(p.lines()):
                    line += 1
                    at[line] = (p, i - 1)
                    parts.append(text)
            runs = [f"    new P{p.number}().run();" for p in programs]
            text = "\n".join(
                [*parts, "  public static void main(String[] args) {", *runs, "  }", "}", ""]
            )
            path = os.path.join(work.name, "Main.java")
            open(path, "w").write(text)
            said = subprocess.run(
                [
                    f"{jdk}/bin/javac",
                    "-nowarn",
                    "-Xlint:none",
                    "-Xmaxerrs",
                    "5000",
                    "-d",
                    os.path.join(work.name, "c"),
                    path,
                ],
                capture_output=True,
                text=True,
            ).stderr
            bad = collections.defaultdict(set)
            for n in re.findall(r"Main\.java:(\d+): error", said):
                p, i = at.get(int(n), (None, None))
                assert p and 0 <= i < len(p.steps), said[:2000]
                bad[p.number].add(i)
            if not bad:
                assert "error" not in said, said
                try:
                    subprocess.run(
                        [
                            f"{jdk}/bin/java",
                            "-Xmx1g",
                            "-Xshare:auto",
                            "-cp",
                            os.path.join(work.name, "c"),
                            "Main",
                        ],
                        stdout=open(os.path.join(work.name, "said.txt"), "w"),
                        stderr=subprocess.DEVNULL,
                        timeout=15,
                    )
                    break
                except subprocess.TimeoutExpired:  # the step after the last has no end
                    last = [
                        l.split(" ")[0].split("/")
                        for l in open(os.path.join(work.name, "said.txt"), errors="replace")
                        if re.match(r"\d+/\d+ ", l)
                    ]
                    p, i = (int(x) for x in last[-1])
                    p = next(q for q in programs if q.number == p)
                    steps = [i for i in range(i + 1, len(p.steps))]
                    if not steps:
                        p = programs[programs.index(p) + 1]
                    print(f"no end: s{seed} {p.steps[steps[0] if steps else 0][:2]}", flush=True)
                    bad[p.number].add(steps[0] if steps else 0)
            for p in programs:
                for i in bad[p.number]:
                    calls.subtract(signature(m) for m in p.steps[i][2])
                    dropped += 1
                p.steps = [s for i, s in enumerate(p.steps) if i not in bad[p.number]]
        steps = sum(len(p.steps) for p in programs)
        joined = [
            HEAD.rstrip("\n"),
            *("".join(p.lines()) for p in programs),
            "  public static void main(String[] args) {",
            *runs,
            "  }",
            "}",
            "",
        ]
        open(os.path.join(out, f"s{seed}.java"), "w").write("\n".join(joined))
        print(f"s{seed}: {steps} steps, {dropped} dropped", flush=True)
    work.cleanup()
    everything = [m for ms in methods.values() for m in ms]
    called = {signature(m) for m in everything if calls[signature(m)] > 0}
    lacks = [signature(m) for m in everything if m.lacks]
    rest = sorted({signature(m) for m in everything if not m.lacks} - called)
    with open(os.path.join(out, "methods.txt"), "w") as f:
        f.write(
            f"{len(called)} called, {len(rest)} not called, {len(lacks)} lacking\n\nnot called:\n"
        )
        f.writelines(f"  {x} {missing.get(x, '')}\n" for x in rest)
        f.write("\nlacking:\n")
        f.writelines(f"  {x}\n" for x in lacks)
    print(f"{len(called)} methods called, {len(rest)} not called, {len(lacks)} lacking")


if __name__ == "__main__":
    main(*sys.argv[1:4], int(sys.argv[4]), int(sys.argv[5]))
