package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A test that does not run: its verdict says that it was skipped, and why. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Disabled {
    String value() default "";
}
