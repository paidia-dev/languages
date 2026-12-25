package org.junit.jupiter.api;

import java.lang.annotation.*;

/** A static method that runs once, after the last test of its class, and as a part of that test. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface AfterAll {}
