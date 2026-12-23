package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A test that does not run, and has no verdict. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Disabled {
    String value() default "";
}
