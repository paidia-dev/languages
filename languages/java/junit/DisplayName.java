package org.junit.jupiter.api;

import java.lang.annotation.*;

/** The name that a test's verdict has instead of the method's. A class's is not shown: no verdict names a class. */
@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
public @interface DisplayName {
    String value();
}
