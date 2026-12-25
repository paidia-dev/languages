package org.junit.jupiter.api;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.junit.jupiter.api.function.Executable;
import org.junit.jupiter.api.function.ThrowingSupplier;

/**
 * The assertions of JUnit 5 that an exercise needs, under their names (docs/plan.md L67). Written for
 * this package: nothing of JUnit is in it. A failure is an `AssertionError` that says what was expected
 * and what came, after the test's own message, a text or code that makes one.
 */
public final class Assertions {
    private Assertions() {}

    public static <T> T fail() {
        throw new AssertionError("the test failed");
    }

    public static <T> T fail(String message) {
        throw new AssertionError(said(message));
    }

    public static <T> T fail(Supplier<String> message) {
        throw new AssertionError(said(message));
    }

    public static void assertTrue(boolean condition) {
        same(true, condition, null);
    }

    public static void assertTrue(boolean condition, String message) {
        same(true, condition, message);
    }

    public static void assertTrue(boolean condition, Supplier<String> message) {
        same(true, condition, message);
    }

    public static void assertFalse(boolean condition) {
        same(false, condition, null);
    }

    public static void assertFalse(boolean condition, String message) {
        same(false, condition, message);
    }

    public static void assertFalse(boolean condition, Supplier<String> message) {
        same(false, condition, message);
    }

    public static void assertNull(Object actual) {
        if (actual != null) differ("null", show(actual), null);
    }

    public static void assertNull(Object actual, String message) {
        if (actual != null) differ("null", show(actual), message);
    }

    public static void assertNull(Object actual, Supplier<String> message) {
        if (actual != null) differ("null", show(actual), message);
    }

    public static void assertNotNull(Object actual) {
        if (actual == null) differ("a value", "null", null);
    }

    public static void assertNotNull(Object actual, String message) {
        if (actual == null) differ("a value", "null", message);
    }

    public static void assertNotNull(Object actual, Supplier<String> message) {
        if (actual == null) differ("a value", "null", message);
    }

    public static void assertSame(Object expected, Object actual) {
        if (expected != actual) differ("the same object, " + show(expected), show(actual), null);
    }

    public static void assertSame(Object expected, Object actual, String message) {
        if (expected != actual) differ("the same object, " + show(expected), show(actual), message);
    }

    public static void assertSame(Object expected, Object actual, Supplier<String> message) {
        if (expected != actual) differ("the same object, " + show(expected), show(actual), message);
    }

    public static void assertNotSame(Object unexpected, Object actual) {
        if (unexpected == actual) differ("another object", "the same, " + show(actual), null);
    }

    public static void assertNotSame(Object unexpected, Object actual, String message) {
        if (unexpected == actual) differ("another object", "the same, " + show(actual), message);
    }

    public static void assertNotSame(Object unexpected, Object actual, Supplier<String> message) {
        if (unexpected == actual) differ("another object", "the same, " + show(actual), message);
    }

    public static void assertNotEquals(Object unexpected, Object actual) {
        if (Objects.equals(unexpected, actual)) differ("anything but " + show(unexpected), show(actual), null);
    }

    public static void assertNotEquals(Object unexpected, Object actual, String message) {
        if (Objects.equals(unexpected, actual)) differ("anything but " + show(unexpected), show(actual), message);
    }

    public static void assertNotEquals(Object unexpected, Object actual, Supplier<String> message) {
        if (Objects.equals(unexpected, actual)) differ("anything but " + show(unexpected), show(actual), message);
    }

    public static <T> T assertInstanceOf(Class<T> expected, Object actual) {
        if (!expected.isInstance(actual))
            differ(expected.getSimpleName(), actual == null ? "null" : kind(actual), null);
        return expected.cast(actual);
    }

    public static <T> T assertInstanceOf(Class<T> expected, Object actual, String message) {
        if (!expected.isInstance(actual))
            differ(expected.getSimpleName(), actual == null ? "null" : kind(actual), message);
        return expected.cast(actual);
    }

    public static <T> T assertInstanceOf(Class<T> expected, Object actual, Supplier<String> message) {
        if (!expected.isInstance(actual))
            differ(expected.getSimpleName(), actual == null ? "null" : kind(actual), message);
        return expected.cast(actual);
    }

    // Java takes the overload that needs no boxing first: without those of a primitive beside its class, a
    // comparison of an `int` with an `Integer` is ambiguous. `short`, `byte` and `float` widen.

    public static void assertEquals(Object expected, Object actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Object expected, Object actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Object expected, Object actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, int actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(int expected, int actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, int actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, Integer actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(int expected, Integer actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, Integer actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Integer expected, int actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Integer expected, int actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Integer expected, int actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(long expected, long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, long actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, Long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(long expected, Long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, Long actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Long expected, long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Long expected, long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Long expected, long actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(double expected, double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, double actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, Double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(double expected, Double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, Double actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Double expected, double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Double expected, double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Double expected, double actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, char actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(char expected, char actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, char actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, Character actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(char expected, Character actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, Character actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Character expected, char actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Character expected, char actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Character expected, char actual, Supplier<String> message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, double actual, double delta) {
        if (!near(expected, actual, delta))
            differ(expected + " ± " + delta, show(actual), null);
    }

    public static void assertEquals(double expected, double actual, double delta, String message) {
        if (!near(expected, actual, delta))
            differ(expected + " ± " + delta, show(actual), message);
    }

    public static void assertEquals(double expected, double actual, double delta, Supplier<String> message) {
        if (!near(expected, actual, delta))
            differ(expected + " ± " + delta, show(actual), message);
    }

    public static void assertArrayEquals(int[] expected, int[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(int[] expected, int[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(int[] expected, int[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(long[] expected, long[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(long[] expected, long[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(long[] expected, long[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(double[] expected, double[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, double delta) {
        if (!near(expected, actual, delta))
            differ(Arrays.toString(expected) + " ± " + delta, Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, double delta, String message) {
        if (!near(expected, actual, delta))
            differ(Arrays.toString(expected) + " ± " + delta, Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, double delta, Supplier<String> message) {
        if (!near(expected, actual, delta))
            differ(Arrays.toString(expected) + " ± " + delta, Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(char[] expected, char[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(char[] expected, char[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(char[] expected, char[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(boolean[] expected, boolean[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(boolean[] expected, boolean[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(boolean[] expected, boolean[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(byte[] expected, byte[] actual) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), null);
    }

    public static void assertArrayEquals(byte[] expected, byte[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(byte[] expected, byte[] actual, Supplier<String> message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(Object[] expected, Object[] actual) {
        if (!Arrays.deepEquals(expected, actual)) differ(Arrays.deepToString(expected), Arrays.deepToString(actual), null);
    }

    public static void assertArrayEquals(Object[] expected, Object[] actual, String message) {
        if (!Arrays.deepEquals(expected, actual)) differ(Arrays.deepToString(expected), Arrays.deepToString(actual), message);
    }

    public static void assertArrayEquals(Object[] expected, Object[] actual, Supplier<String> message) {
        if (!Arrays.deepEquals(expected, actual)) differ(Arrays.deepToString(expected), Arrays.deepToString(actual), message);
    }

    public static void assertIterableEquals(Iterable<?> expected, Iterable<?> actual) {
        same(listed(expected), listed(actual), null);
    }

    public static void assertIterableEquals(Iterable<?> expected, Iterable<?> actual, String message) {
        same(listed(expected), listed(actual), message);
    }

    public static void assertIterableEquals(Iterable<?> expected, Iterable<?> actual, Supplier<String> message) {
        same(listed(expected), listed(actual), message);
    }

    public static <T extends Throwable> T assertThrows(Class<T> expected, Executable code) {
        return thrown(expected, code, false, null);
    }

    public static <T extends Throwable> T assertThrows(Class<T> expected, Executable code, String message) {
        return thrown(expected, code, false, message);
    }

    public static <T extends Throwable> T assertThrows(Class<T> expected, Executable code, Supplier<String> message) {
        return thrown(expected, code, false, message);
    }

    public static <T extends Throwable> T assertThrowsExactly(Class<T> expected, Executable code) {
        return thrown(expected, code, true, null);
    }

    public static <T extends Throwable> T assertThrowsExactly(Class<T> expected, Executable code, String message) {
        return thrown(expected, code, true, message);
    }

    public static <T extends Throwable> T assertThrowsExactly(Class<T> expected, Executable code, Supplier<String> message) {
        return thrown(expected, code, true, message);
    }

    public static void assertDoesNotThrow(Executable code) {
        assertDoesNotThrow(() -> {
            code.execute();
            return null;
        }, (Object) null);
    }

    public static void assertDoesNotThrow(Executable code, String message) {
        assertDoesNotThrow(() -> {
            code.execute();
            return null;
        }, (Object) message);
    }

    public static void assertDoesNotThrow(Executable code, Supplier<String> message) {
        assertDoesNotThrow(() -> {
            code.execute();
            return null;
        }, (Object) message);
    }

    public static <T> T assertDoesNotThrow(ThrowingSupplier<T> code) {
        return assertDoesNotThrow(code, (Object) null);
    }

    public static <T> T assertDoesNotThrow(ThrowingSupplier<T> code, String message) {
        return assertDoesNotThrow(code, (Object) message);
    }

    public static <T> T assertDoesNotThrow(ThrowingSupplier<T> code, Supplier<String> message) {
        return assertDoesNotThrow(code, (Object) message);
    }

    private static <T> T assertDoesNotThrow(ThrowingSupplier<T> code, Object message) {
        try {
            return code.get();
        } catch (Throwable thrown) {
            var other = new Unequal("no exception", thrown.toString(), said(message));
            other.initCause(thrown);
            throw other;
        }
    }

    /** Runs them all, and then fails with what each one that failed says. */
    public static void assertAll(Executable... all) {
        assertAll(null, all);
    }

    public static void assertAll(String heading, Executable... all) {
        assertAll(heading, Arrays.asList(all));
    }

    public static void assertAll(Collection<Executable> all) {
        assertAll(null, all);
    }

    public static void assertAll(String heading, Collection<Executable> all) {
        Throwable first = null;
        int failed = 0;
        var said = new StringBuilder();
        for (var one : all) {
            try {
                one.execute();
            } catch (Throwable thrown) {
                if (first == null) first = thrown;
                failed++;
                var own = thrown instanceof AssertionError && thrown.getMessage() != null;
                said.append("\n").append(own ? thrown.getMessage() : thrown.toString());
            }
        }
        if (first == null) return;
        var error = new AssertionError((heading == null ? "" : heading + ": ") + failed + " of " + all.size() + " failed" + said);
        error.initCause(first);
        throw error;
    }

    public static void assertAll(Stream<Executable> all) {
        assertAll(null, all.toList());
    }

    public static void assertAll(String heading, Stream<Executable> all) {
        assertAll(heading, all.toList());
    }

    @SuppressWarnings("unchecked")
    private static <T extends Throwable> T thrown(Class<T> expected, Executable code, boolean exactly, Object message) {
        try {
            code.execute();
        } catch (Throwable thrown) {
            if (exactly ? thrown.getClass() == expected : expected.isInstance(thrown)) return (T) thrown;
            var other = new Unequal(expected.getSimpleName(), thrown.toString(), said(message));
            other.initCause(thrown);
            throw other;
        }
        differ(expected.getSimpleName(), "no exception", message);
        return null;
    }

    private static boolean near(double[] expected, double[] actual, double delta) {
        if (expected == null || actual == null) return expected == actual;
        if (expected.length != actual.length) return false;
        for (int i = 0; i < expected.length; i++) if (!near(expected[i], actual[i], delta)) return false;
        return true;
    }

    private static boolean near(double expected, double actual, double delta) {
        return Double.compare(expected, actual) == 0 || Math.abs(expected - actual) <= delta;
    }

    private static List<Object> listed(Iterable<?> values) {
        if (values == null) return null;
        var all = new ArrayList<Object>();
        for (var value : values) all.add(value);
        return all;
    }

    private static void same(Object expected, Object actual, Object message) {
        if (Objects.equals(expected, actual)) return;
        var alike = show(expected).equals(show(actual));
        differ(alike ? kind(expected) : show(expected), alike ? kind(actual) : show(actual), message);
    }

    private static void differ(String expected, String actual, Object message) {
        throw new Unequal(expected, actual, said(message));
    }

    /** What the test's author says: a text, or code that makes it, which runs only when it is needed. */
    private static String said(Object message) {
        return message instanceof Supplier<?> code ? String.valueOf(code.get()) : (String) message;
    }

    /** A failed comparison: its two values apart, for the verdict, and what the test's author says of it. */
    public static final class Unequal extends AssertionError {
        public final String expected;
        public final String actual;
        public final String said;

        Unequal(String expected, String actual, String said) {
            super((said == null ? "" : said + "\n") + "expected " + expected + ", got " + actual);
            this.expected = expected;
            this.actual = actual;
            this.said = said == null ? "" : said;
        }
    }

    private static String show(Object value) {
        return switch (value) {
            case String text -> "\"" + text + "\"";
            case Character character -> "'" + character + "'";
            case Object[] array -> Arrays.deepToString(array);
            case null, default -> String.valueOf(value);
        };
    }

    /** For two values that read alike and are not equal. */
    private static String kind(Object value) {
        return show(value) + " (" + value.getClass().getSimpleName() + ")";
    }
}
