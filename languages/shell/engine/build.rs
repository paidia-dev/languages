// SPDX-License-Identifier: MIT OR Apache-2.0
//! The module's memory. Its own stack: 64 MiB, for scripts whose functions call themselves (rustc's
//! default, 1 MiB, holds some 50 such calls); beyond it the browser's stack is the bound. All of
//! it: 1 GiB, a bound on what one script can take from the reader's machine.

fn main() {
    println!("cargo::rustc-link-arg-cdylib=-zstack-size={}", 64 << 20);
    println!("cargo::rustc-link-arg-cdylib=--max-memory={}", 1 << 30);
}
