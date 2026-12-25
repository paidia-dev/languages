package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A static method that runs once, before the first test of its class. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface BeforeAll {}
