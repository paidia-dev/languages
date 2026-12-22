/*
 * What ../ir.cpp calls in a program it made of a text, beside the C library: for wasm32, where the
 * rest is the C package's (../../cc/runtime), and for wasm64, where this is all.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#ifdef __wasm64__
#include <fcntl.h>
#include <signal.h>
#include <wasi/api.h>
#endif

__attribute__((import_module("playground"), import_name("undefined"))) void
host_undefined(const char *file, uint32_t line, uint32_t column, const char *message);

/* The program did what LLVM leaves undefined, at a place of the text. */
_Noreturn void __playground_undefined(int line, int column, const char *message);
_Noreturn void __playground_undefined(int line, int column, const char *message) {
  host_undefined("main.ll", line, column, message);
  _exit(1);
}

#include "format.h"

/* Before a call of `printf' and its like. `types' has a letter for each value the call passes. */
void __playground_format(const char *types, const char *format, int line, int column);
void __playground_format(const char *types, const char *format, int line, int column) {
  char message[200];
  if (format_error(types, format, sizeof(void *) == 8, message, sizeof message))
    __playground_undefined(line, column, message);
}

/* C's `div' as Linux's processors return it: both numbers in one register. */
uint64_t __playground_div(int of, int by);
uint64_t __playground_div(int of, int by) {
  div_t both = div(of, by);
  return (uint32_t)both.quot | (uint64_t)both.rem << 32;
}

#ifdef __wasm64__
/* As in ../../cc/runtime/ubsan.c and library.c. */
__attribute__((export_name("flush"))) void __playground_flush(void) { fflush(stdout); }

static _Noreturn void stop(const char *message) {
  host_undefined("", 0, 0, message);
  _exit(1);
}
/* The check of the C library's `malloc' and `free' (modules/languages/_llvm-ir/library64.patch). */
_Noreturn void __playground_heap(void);
_Noreturn void __playground_heap(void) {
  stop("the heap is damaged: memory was freed twice, freed without `malloc`, or written past its "
       "end");
}
/* A function that has an array finds the value after it changed (`-fstack-protector'). */
uintptr_t __stack_chk_guard = 0xff0a000d;
_Noreturn void __stack_chk_fail(void);
_Noreturn void __stack_chk_fail(void) { stop("a local array was written past its end"); }

/* Emscripten's `abort' calls no handler of SIGABRT. */
_Noreturn void abort(void) {
  struct sigaction now;
  if (sigaction(SIGABRT, 0, &now) == 0 && now.sa_handler != SIG_DFL)
    raise(SIGABRT);
  __builtin_trap();
}

/*
 * Emscripten's library for programs outside a page opens no file. The host has files in memory
 * (../../cc/wasi.ts), of which the descriptor 3 is the root, and the current directory.
 */
static const char *from_root(const char *path) {
  while (*path == '/')
    path++;
  return *path ? path : ".";
}
int __syscall_openat(int, const char *path, int flags, ...);
int __syscall_openat(int, const char *path, int flags, ...) {
  __wasi_fd_t file;
  path = from_root(path);
  const int error = __wasi_path_open(
      3, 0, path, strlen(path),
      (flags & O_CREAT ? __WASI_OFLAGS_CREAT : 0) | (flags & O_DIRECTORY ? __WASI_OFLAGS_DIRECTORY : 0) |
          (flags & O_EXCL ? __WASI_OFLAGS_EXCL : 0) | (flags & O_TRUNC ? __WASI_OFLAGS_TRUNC : 0),
      0, 0, flags & O_APPEND ? __WASI_FDFLAGS_APPEND : 0, &file);
  return error ? -error : (int)file;
}
int __syscall_unlinkat(int, const char *path, int);
int __syscall_unlinkat(int, const char *path, int) {
  return -__wasi_path_unlink_file(3, from_root(path), strlen(from_root(path)));
}
int __syscall_rmdir(const char *path);
int __syscall_rmdir(const char *path) {
  return -__wasi_path_remove_directory(3, from_root(path), strlen(from_root(path)));
}
#endif
