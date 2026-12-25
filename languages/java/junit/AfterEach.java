package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A method that runs after each test of its class, on the same object, also after one that failed. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface AfterEach {}
