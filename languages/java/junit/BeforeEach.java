package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A method that runs before each test of its class, on the same new object. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface BeforeEach {}
