package org.junit.jupiter.api.function;

/** Code that gives a value and may throw anything. */
@FunctionalInterface
public interface ThrowingSupplier<T> {
    T get() throws Throwable;
}
