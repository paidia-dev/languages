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
    void setUp() { cart = new Cart(); cart.add(1); }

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
        }
    }

    static class Alone {
        @Test
        void refuses() { assertThrows(IllegalArgumentException.class, () -> { throw new NumberFormatException(); }); }
    }
}
`.replace("@Nested\n", "\n"),
    gives: `ok
ok zAdds
ok each test has a cart of its own
ok later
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
    name: "tests that do not compile are not the reader's mistake",
    code: "int x = 1;\n",
    tests: `${JUNIT}\n@Test\nvoid one() {\n    assertEqual(x, 1);\n}\n`,
    gives:
      "error\nFAIL Tests.java: line 6: cannot find symbol\n  symbol:   method assertEqual(int,int)\n  location: class Main",
  },
  {
    name: "a program without the method is told so, in javac's words",
    code: "class Sum {}\n",
    tests: `${JUNIT}@Test void one() { assertEquals(0, Sum.total()); }\n`,
    gives:
      "error\nFAIL Tests.java: line 3: cannot find symbol\n  symbol:   method total()\n  location: class Sum",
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
