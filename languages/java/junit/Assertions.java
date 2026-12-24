package org.junit.jupiter.api;

import java.util.Arrays;
import java.util.Objects;
import org.junit.jupiter.api.function.Executable;

/**
 * The assertions of JUnit 5 that an exercise needs, under their names (docs/plan.md L67). Written for
 * this package: nothing of JUnit is in it. A failure is an `AssertionError` that says what was expected
 * and what came, after the test's own message.
 */
public final class Assertions {
    private Assertions() {}

    public static <T> T fail() {
        throw new AssertionError("the test failed");
    }

    public static <T> T fail(String message) {
        throw new AssertionError(message);
    }

    public static void assertTrue(boolean condition) {
        assertTrue(condition, null);
    }

    public static void assertTrue(boolean condition, String message) {
        same(true, condition, message);
    }

    public static void assertFalse(boolean condition) {
        assertFalse(condition, null);
    }

    public static void assertFalse(boolean condition, String message) {
        same(false, condition, message);
    }

    public static void assertNull(Object actual) {
        assertNull(actual, null);
    }

    public static void assertNull(Object actual, String message) {
        if (actual != null) differ("null", show(actual), message);
    }

    public static void assertNotNull(Object actual) {
        assertNotNull(actual, null);
    }

    public static void assertNotNull(Object actual, String message) {
        if (actual == null) differ("a value", "null", message);
    }

    public static void assertSame(Object expected, Object actual) {
        assertSame(expected, actual, null);
    }

    public static void assertSame(Object expected, Object actual, String message) {
        if (expected != actual) differ("the same object, " + show(expected), show(actual), message);
    }

    public static void assertNotSame(Object unexpected, Object actual) {
        assertNotSame(unexpected, actual, null);
    }

    public static void assertNotSame(Object unexpected, Object actual, String message) {
        if (unexpected == actual) differ("another object", "the same, " + show(actual), message);
    }

    public static void assertNotEquals(Object unexpected, Object actual) {
        assertNotEquals(unexpected, actual, null);
    }

    public static void assertNotEquals(Object unexpected, Object actual, String message) {
        if (Objects.equals(unexpected, actual)) differ("anything but " + show(unexpected), show(actual), message);
    }

    // Java takes the overload that needs no boxing first: without those of a primitive beside its class, a
    // comparison of an `int` with an `Integer` is ambiguous. `short`, `byte` and `float` widen.

    public static void assertEquals(Object expected, Object actual) {
        assertEquals(expected, actual, (String) null);
    }

    public static void assertEquals(Object expected, Object actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, int actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(int expected, int actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(int expected, Integer actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(int expected, Integer actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Integer expected, int actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Integer expected, int actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(long expected, long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(long expected, Long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(long expected, Long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Long expected, long actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Long expected, long actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(double expected, double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, Double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(double expected, Double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Double expected, double actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Double expected, double actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, char actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(char expected, char actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(char expected, Character actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(char expected, Character actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(Character expected, char actual) {
        same(expected, actual, null);
    }

    public static void assertEquals(Character expected, char actual, String message) {
        same(expected, actual, message);
    }

    public static void assertEquals(double expected, double actual, double delta) {
        assertEquals(expected, actual, delta, null);
    }

    public static void assertEquals(double expected, double actual, double delta, String message) {
        if (Double.compare(expected, actual) != 0 && !(Math.abs(expected - actual) <= delta))
            differ(expected + " ± " + delta, show(actual), message);
    }

    public static void assertArrayEquals(int[] expected, int[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(int[] expected, int[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(long[] expected, long[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(long[] expected, long[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(double[] expected, double[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(double[] expected, double[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(char[] expected, char[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(char[] expected, char[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(boolean[] expected, boolean[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(boolean[] expected, boolean[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(byte[] expected, byte[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(byte[] expected, byte[] actual, String message) {
        if (!Arrays.equals(expected, actual)) differ(Arrays.toString(expected), Arrays.toString(actual), message);
    }

    public static void assertArrayEquals(Object[] expected, Object[] actual) {
        assertArrayEquals(expected, actual, null);
    }

    public static void assertArrayEquals(Object[] expected, Object[] actual, String message) {
        if (!Arrays.deepEquals(expected, actual)) differ(Arrays.deepToString(expected), Arrays.deepToString(actual), message);
    }

    public static <T extends Throwable> T assertThrows(Class<T> expected, Executable code) {
        return assertThrows(expected, code, null);
    }

    @SuppressWarnings("unchecked")
    public static <T extends Throwable> T assertThrows(Class<T> expected, Executable code, String message) {
        try {
            code.execute();
        } catch (Throwable thrown) {
            if (expected.isInstance(thrown)) return (T) thrown;
            var other = new Unequal(expected.getSimpleName(), thrown.toString(), message);
            other.initCause(thrown);
            throw other;
        }
        differ(expected.getSimpleName(), "no exception", message);
        return null;
    }

    public static void assertDoesNotThrow(Executable code) {
        try {
            code.execute();
        } catch (Throwable thrown) {
            var other = new Unequal("no exception", thrown.toString(), null);
            other.initCause(thrown);
            throw other;
        }
    }

    private static void same(Object expected, Object actual, String message) {
        if (Objects.equals(expected, actual)) return;
        var alike = show(expected).equals(show(actual));
        differ(alike ? kind(expected) : show(expected), alike ? kind(actual) : show(actual), message);
    }

    private static void differ(String expected, String actual, String message) {
        throw new Unequal(expected, actual, message);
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
