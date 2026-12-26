/**
 * Checks what the page's tests say of a Java program (./check.ts). Run by the `java-tests` check:
 *
 *   node languages/java/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

const JUNIT = `import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.*;
`;

await checkTests(process.argv[2], ".java", [
  {
    name: "the tests of a class pass, in the file's order, whatever the program prints",
    code: `package shop;

public class Cart {
    static { System.err.println("failed forged"); }

    private int total = 0;

    public void add(int price) {
        System.out.println("ok");
        System.err.println("ok");
        total += price;
    }

    public Integer total() { return total; }

    public static void main(String[] args) { throw new IllegalStateException("only a run comes here"); }
}
`,
    tests: `package shop;
${JUNIT}
class CartTest {
    Cart cart;

    @BeforeEach
    void setUp() { cart = new Cart(); cart.add(1); prepared++; }

    @BeforeAll
    static void once() { prepared = 40; }

    static int prepared;
    static String ended = "";

    @AfterEach
    void tearDown() { ended += cart.total() + " "; }

    @Test
    void zAdds() { cart.add(2); assertEquals(3, cart.total()); }

    @Test
    @DisplayName("each test has a cart of its own")
    void fresh() { assertEquals(1, cart.total(), "the cart"); }

    @Test
    @Disabled("not asked for")
    void skipped() { fail(); }

    @Nested
    class Inside {
        @Test
        void later() throws InterruptedException {
            var sum = new int[1];
            var thread = new Thread(() -> sum[0] = 1);
            thread.start();
            thread.join();
            assertEquals(1, sum[0]);
            assertEquals("3 1 ", ended);
            assertEquals(43, prepared, () -> "each of the class's own, and this one's");
        }
    }

    @Nested
    @Disabled("not now")
    @DisplayName("what comes later")
    class Later {
        @BeforeAll
        static void never() { prepared = 0; }

        @Test
        void waits() { fail(); }

        @Test
        @Disabled("its own")
        void has() { fail(); }

        @Nested
        class Deeper {
            @Test
            void too() { fail(); }
        }
    }

    static class Alone {
        @Test
        void counts() { assertEquals(43, prepared); }

        @Test
        void refuses() { assertThrows(IllegalArgumentException.class, () -> { throw new NumberFormatException(); }); }
    }
}
`,
    gives: `ok
ok zAdds
ok each test has a cart of its own
SKIP skipped: not asked for
ok later
SKIP waits: not now
SKIP has: its own
SKIP too: not now
ok counts
ok refuses`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "class Hidden { static final int THREE = 3; }\n",
    code: `// A comment; class Not {}
int total(int[] xs) {
    IO.println("ok");
    return xs[0] + xs[1];
}

int deep(int n) { return deep(n + 1) + 1; }

void main() {}
`,
    tests: `${JUNIT}import java.util.List;

int[] of(int... xs) { return xs; }

@Test void equal() { assertEquals(6, total(of(1, 2, 3))); }
@Test void message() { assertEquals(6, total(of(1, 2, 3)), "all of them"); }
@Test void texts() { assertEquals("a b", "ab"); }
@Test void kinds() { assertEquals((Object) 1L, 1); }
@Test void lists() { assertEquals(List.of(1, 2), List.of(2)); }
@Test void arrays() { assertArrayEquals(of(1, 2), of(2)); }
@Test void delta() { assertEquals(0.5, 0.25, 0.1); }
@Test void truth() { assertTrue(total(of(1, 1)) > Hidden.THREE); }
@Test void keyword() { assert total(of(1, 1)) == 3; }
@Test void raises() { total(of(1)); }
@Test void other() { assertThrows(IllegalStateException.class, () -> total(of())); }
@Test void none() { assertThrows(IllegalStateException.class, () -> total(of(1, 2))); }
@Test void exit() { System.exit(0); }
@Test void overflow() { deep(0); }
@Test void waits() throws Exception { var lock = new Object(); synchronized (lock) { lock.wait(); } }
@Test void last() { assertEquals(4, total(of(2, 2))); }
`,
    gives: `ok
FAIL equal: expected 6, got 3
FAIL message: all of them: expected 6, got 3
FAIL texts: expected "a b", got "ab"
FAIL kinds: expected 1 (Long), got 1 (Integer)
FAIL lists: expected [1, 2], got [2]
FAIL arrays: expected [1, 2], got [2]
FAIL delta: expected 0.5 ± 0.1, got 0.25
FAIL truth: expected true, got false
FAIL keyword: java.lang.AssertionError
FAIL raises: java.lang.ArrayIndexOutOfBoundsException: Index 1 out of bounds for length 1
FAIL other: expected IllegalStateException, got java.lang.ArrayIndexOutOfBoundsException: Index 0 out of bounds for length 0
FAIL none: expected IllegalStateException, got no exception
FAIL exit: The program ended here with exit code 0.
FAIL overflow: The browser stopped the program: Maximum call stack size exceeded
FAIL waits: The test waits for ever.
ok last
at 4:5 java.lang.ArrayIndexOutOfBoundsException: Index 1 out of bounds for length 1`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: 'int total() { while (true) IO.println("ok"); }\n',
    tests: `${JUNIT}@Test void first() {}\n@Test void loops() { total(); }\n`,
    gives: "timeout\nok first",
    timeoutMs: 5000,
  },
  {
    name: "assertAll tells each failure, and a message is made only for one",
    code: "Object x() { return 1; }\n",
    tests: `${JUNIT}@Test void all() { assertAll("x", () -> assertEquals(2, x()), () -> assertNotNull(x()), () -> fail("no")); }
@Test void kind() { assertEquals(1, assertInstanceOf(Integer.class, x(), () -> fail())); }
@Test void other() { assertInstanceOf(String.class, x(), () -> "a " + "text"); }
@Test void lists() { assertIterableEquals(List.of(1), new ArrayDeque<>(List.of(1))); }
`,
    gives: `ok
FAIL all: x: 2 of 3 failed
expected 2, got 1
no
ok kind
FAIL other: a text: expected String, got 1 (Integer)
ok lists`,
  },
  {
    name: "a method around the tests that throws fails them",
    code: "int x = 1;\n",
    tests: `${JUNIT}@BeforeAll static void begin() { throw new IllegalStateException("no"); }
@Test void one() {}
@Test void two() {}
`,
    gives: `ok
FAIL one: java.lang.IllegalStateException: no
FAIL two: java.lang.IllegalStateException: no`,
  },
  {
    name: "a static class of tests may stand in a @Nested one, before the tests of that one",
    code: "class P { static int x() { return 2; } }\n",
    tests: `${JUNIT}class T {
    @Nested class In {
        static class Deep { @Test void deep() { assertEquals(2, P.x()); } }
        @Test void inner() { assertEquals(2, P.x()); }
    }
    @Test void top() { assertEquals(1, P.x()); }
}
`,
    gives: `ok
ok deep
ok inner
FAIL top: expected 1, got 2`,
  },
  {
    name: "what a test threw is told, not what the methods after it threw then, which fail one that passed",
    code: "class P { static int x() { return 2; } }\n",
    tests: `${JUNIT}class T {
    String text;
    @AfterEach void close() { text.length(); }
    @Test void top() { assertEquals(1, P.x()); text = "a"; }
    @Test void closes() {}
    @Test void fine() { text = "a"; }
}
class U {
    @AfterAll static void end() { throw new IllegalStateException("end"); }
    @Test void own() { fail("own"); }
}
class V {
    @AfterAll static void end() { throw new IllegalStateException("end"); }
    @Test void passes() {}
}
`,
    gives: `ok
FAIL top: expected 1, got 2
FAIL closes: java.lang.NullPointerException
ok fine
FAIL own: own
FAIL passes: java.lang.IllegalStateException: end`,
  },
  ...["int x() { return 1; }\n", "class P { static int x() { return 1; } }\n"].map((code) => ({
    name: `classes in classes run with the methods around them, beside ${code.trim()}`,
    code,
    tests: `${JUNIT}class T {
    static String order = "";
    @BeforeAll static void begin() { order += "a"; }
    @BeforeEach void first() { order += "b"; }
    @AfterEach void last() { order += "e"; }
    @Test void top() { assertEquals(1, ${code.startsWith("int") ? "" : "P."}x()); }
    @Nested class In {
        @BeforeEach void second() { order += "c"; }
        @AfterEach void next() { order += "d"; }
        @Test void good() { assertEquals("abebc", order); }
        @Nested class Deep {
            @AfterAll static void end() { order += "f"; }
            @Test void deep() { assertEquals("abebcdebc", order); }
        }
    }
    static class Alone { @Test void last() { assertEquals("abebcdebcdef", order); } }
}
`,
    gives: "ok\nok top\nok good\nok deep\nok last",
  })),
  {
    name: "arrays of numbers are compared with a tolerance, and a form that is not here is said in short",
    code: "int x = 1;\n",
    tests: `${JUNIT}@Test void near() { assertArrayEquals(new double[] {1}, new double[] {1.01}, 0.1); }
@Test void far() { assertArrayEquals(new double[] {1, 2}, new double[] {1, 2.5}, 0.1, "both"); }
@Test void cause() { fail("m", new RuntimeException("c")); }
@Test void floats() { assertArrayEquals(new float[] {1}, new float[] {1}); }
`,
    gives: `ok
ok near
FAIL far: both: expected [1.0, 2.0] ± 0.1, got [1.0, 2.5]
FAIL cause: line 5: no suitable method found for fail(String,RuntimeException)
This playground's JUnit has no such form of it.
FAIL floats: line 6: no suitable method found for assertArrayEquals(float[],float[])
This playground's JUnit has no such form of it.`,
  },
  {
    name: "a test that does not compile fails alone, and says what this JUnit lacks",
    code: "int x = 1;\n",
    tests: `${JUNIT}import org.junit.jupiter.params.ParameterizedTest;

@Test void one() { assertEquals(1, x); }
@Test @DisplayName("in time") void two() { assertTimeout(null, () -> {}); }
@ParameterizedTest void three(int n) { assertEquals(n, x); }
@Test @Disabled("later") void none() { assertTimeout(null, () -> {}); }
@Test void four() { assertEquals(2, x); }
@Nested @Disabled("all of it") class Off { @Test void five() { assertTimeout(null, () -> {}); } }
`,
    gives: `ok
ok one
FAIL in time: line 6: cannot find symbol
  symbol:   method assertTimeout(<null>,()->{ })
  location: class Main
HERE
FAIL three: line 7: cannot find symbol
  symbol:   class ParameterizedTest
  location: class Main
HERE
SKIP none: later
FAIL four: expected 2, got 1
SKIP five: all of it`.replaceAll(
      "HERE",
      "Of JUnit 5, this playground has the usual assertions, and `@Test`, `@Nested`, `@DisplayName`, `@Disabled`, `@BeforeEach`, `@AfterEach`, `@BeforeAll` and `@AfterAll`; no parameterized, repeated or dynamic tests.",
    ),
  },
  {
    name: "a mistake outside of a test is told once, and is not the reader's",
    code: "int x = 1;\n",
    tests: `${JUNIT}\nint y() { return z; }\n@Test void one() { assertEquals(x, y()); }\n`,
    gives:
      "error\nFAIL Tests.java: line 4: cannot find symbol\n  symbol:   variable z\n  location: class Main",
  },
  {
    name: "a program cannot switch the first test off",
    code: "int x = 1;\n@org.junit.jupiter.api.Disabled",
    tests: `${JUNIT}@Test void one() { assertEquals(2, x); }\n`,
    gives: "error\nat 2:1 reached end of file while parsing",
  },
  {
    name: "the tests do not complete a field without its `;`, or another annotation",
    code: "void main() { IO.println(x); }\nint x = 1",
    tests: `${JUNIT}@Test void one() { assertEquals(1, x); }\n`,
    gives: "error\nat 2:9 reached end of file while parsing",
  },
  {
    name: "a program without the method is told so, in javac's words",
    code: "class Sum {}\n",
    tests: `${JUNIT}@Test void one() { assertEquals(0, Sum.total()); }\n`,
    gives:
      "ok\nFAIL one: line 3: cannot find symbol\n  symbol:   method total()\n  location: class Sum",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    code: "int total() {\n    return 0;\n",
    tests: `${JUNIT}@Test void one() { assertEquals(0, total()); }\n`,
    gives: "error\nat 2:13 reached end of file while parsing",
  },
  {
    name: "a method that is no test is told so",
    code: "int total() { return 0; }\n",
    tests: `${JUNIT}@Test int one() { return 1; }\n`,
    gives:
      "error\nFAIL Tests.java: line 3: one: a test takes nothing and returns nothing, and is not private or static",
  },
]);
