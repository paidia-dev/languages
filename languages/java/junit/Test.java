package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A method that is a test: it takes nothing and fails with what it throws. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Test {}
