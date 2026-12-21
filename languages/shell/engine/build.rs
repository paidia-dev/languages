// SPDX-License-Identifier: MIT OR Apache-2.0
//! The module's own stack: 64 MiB, for scripts whose functions call themselves (rustc's default,
//! 1 MiB, holds some 50 such calls). Beyond it the browser's stack is the bound.

fn main() {
    println!("cargo::rustc-link-arg-cdylib=-zstack-size={}", 64 << 20);
}
