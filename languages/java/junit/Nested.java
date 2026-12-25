package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A class of tests inside another, each on an object of its own in one of the outer class. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
public @interface Nested {}
