/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Gforth in a worker: one run of its image on a program (page.fs), with the
 * page in the place of the terminal. This file holds what the worker calls,
 * what Emscripten's C library lacks here, and what stands in for a memory
 * fault, which WebAssembly tells the worker and not the program.
 */
#include "config.h"
#include "forth.h"
#include <emscripten.h>
#include <emscripten/threading.h>
#include <errno.h>
#include <stdarg.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <wasi/api.h>

#define PAGE(name) __attribute__((import_module("page"), import_name(name)))
/* Prints bytes on stdout (1) or stderr (2). */
PAGE("print") extern void page_print(int stream, const void *bytes, int length);
/* How many bytes of the input are left. */
PAGE("left") extern int page_left(void);

/* Emscripten's file system keeps an unfinished line to itself: what is printed goes past it. */
__wasi_errno_t __real___wasi_fd_write(__wasi_fd_t, const __wasi_ciovec_t *, size_t,
                                      __wasi_size_t *);
__wasi_errno_t __wrap___wasi_fd_write(__wasi_fd_t fd, const __wasi_ciovec_t *parts, size_t count,
                                      __wasi_size_t *written) {
  if (fd != 1 && fd != 2) return __real___wasi_fd_write(fd, parts, count, written);
  *written = 0;
  for (size_t i = 0; i < count; i++) {
    if (parts[i].buf_len) page_print(fd, parts[i].buf, parts[i].buf_len);
    *written += parts[i].buf_len;
  }
  return 0;
}

/* The page is no terminal, but Emscripten's stdin says it is one. */
int isatty(int fd) {
  errno = ENOTTY;
  return 0;
}
/* What `KEY?' asks: Emscripten's stdin does not know how much more it has. */
int __real_ioctl(int, int, ...);
int __wrap_ioctl(int fd, int request, ...) {
  va_list rest;
  va_start(rest, request);
  int *argument = va_arg(rest, int *);
  va_end(rest);
  if (fd != 0 || request != FIONREAD) return __real_ioctl(fd, request, argument);
  *argument = page_left();
  return 0;
}
/* Emscripten's gives a byte from 128 on as a number below 0, which its files take for the end. */
__attribute__((import_module("wasi_snapshot_preview1"), import_name("fd_read")))
__wasi_errno_t page_read(__wasi_fd_t, const __wasi_iovec_t *, size_t, __wasi_size_t *);
int __wrap__wasmfs_stdin_get_char(void) {
  uint8_t byte;
  __wasi_iovec_t into = {&byte, 1};
  __wasi_size_t length = 0;
  page_read(0, &into, 1, &length);
  return length ? byte : -1;
}
/* What `MS' waits with: Emscripten's returns at once. Nothing else is to be done meanwhile. */
int __real_pselect(int, fd_set *, fd_set *, fd_set *, const struct timespec *, const sigset_t *);
int __wrap_pselect(int count, fd_set *reads, fd_set *writes, fd_set *errors,
                   const struct timespec *time, const sigset_t *mask) {
  if (count || !time) return __real_pselect(count, reads, writes, errors, time, mask);
  emscripten_thread_sleep(time->tv_sec * 1e3 + time->tv_nsec / 1e6);
  return 0;
}

/*
 * Below the module's data is nothing, and an address there is a mistake, which
 * a system with memory protection stops. The engine looks at the addresses
 * that `@`, `!` and their like take (gforth.patch); these are the C functions
 * behind the words that work on a range: MOVE, FILL, COMPARE, TYPE and others.
 * They refuse one that goes past the end of the memory, too.
 */
extern void gforth_segv(void *address);
extern char __global_base;
static void look(const void *address, UCell length) {
  UCell from = (UCell)address, size = __builtin_wasm_memory_size(0) * 65536;
  if (length && (from < (UCell)&__global_base || from > size || length > size - from))
    gforth_segv((void *)address);
}
void *__real_memmove(void *, const void *, size_t);
void *__wrap_memmove(void *to, const void *from, size_t n) {
  look(to, n);
  look(from, n);
  return __real_memmove(to, from, n);
}
void *__real_memset(void *, int, size_t);
void *__wrap_memset(void *to, int byte, size_t n) {
  look(to, n);
  return __real_memset(to, byte, n);
}
int __real_memcmp(const void *, const void *, size_t);
int __wrap_memcmp(const void *a, const void *b, size_t n) {
  look(a, n);
  look(b, n);
  return __real_memcmp(a, b, n);
}
void __real_cmove(Char *, Char *, UCell);
void __wrap_cmove(Char *from, Char *to, UCell n) {
  look(from, n);
  look(to, n);
  __real_cmove(from, to, n);
}
void __real_cmove_up(Char *, Char *, UCell);
void __wrap_cmove_up(Char *from, Char *to, UCell n) {
  look(from, n);
  look(to, n);
  __real_cmove_up(from, to, n);
}
size_t __real_fwrite(const void *, size_t, size_t, FILE *);
size_t __wrap_fwrite(const void *from, size_t size, size_t n, FILE *file) {
  look(from, size * n);
  return __real_fwrite(from, size, n, file);
}
Cell __real_to_float(Char *, UCell, Float *, Char);
Cell __wrap_to_float(Char *text, UCell n, Float *r, Char dot) {
  look(text, n);
  return __real_to_float(text, n, r, dot);
}
Float __real_v_star(Float *, Cell, Float *, Cell, UCell);
Float __wrap_v_star(Float *a, Cell na, Float *b, Cell nb, UCell n) {
  look(a, n);
  look(b, n);
  return __real_v_star(a, na, b, nb, n);
}
void __real_faxpy(Float, Float *, Cell, Float *, Cell, UCell);
void __wrap_faxpy(Float r, Float *a, Cell na, Float *b, Cell nb, UCell n) {
  look(a, n);
  look(b, n);
  __real_faxpy(r, a, na, b, nb, n);
}
struct Cellquad __real_read_line(Char *, UCell, FILE *);
struct Cellquad __wrap_read_line(Char *to, UCell n, FILE *file) {
  look(to, n);
  return __real_read_line(to, n, file);
}
size_t __real_fread(void *, size_t, size_t, FILE *);
size_t __wrap_fread(void *to, size_t size, size_t n, FILE *file) {
  look(to, size * n);
  return __real_fread(to, size, n, file);
}

/* Writes a file of the module's own memory: the image, the program. */
EMSCRIPTEN_KEEPALIVE void put_file(char *name, char *bytes, int length) {
  FILE *file = fopen(name, "wb");
  if (length) fwrite(bytes, 1, length, file);
  fclose(file);
}

/* Runs the program, and gives what the run ended with (page.fs). `steps': whether it tells each. */
EMSCRIPTEN_KEEPALIVE int run(int steps) {
#define PAGE_WORD(name) "s\" " name "\" page-words find-name-in name>interpret execute "
  static char only[] = PAGE_WORD("run-page");
  static char watched[] = PAGE_WORD("watch-page") PAGE_WORD("run-page");
  char *argv[] = {"gforth", "-i", "/gforth.fi", "-e", steps ? watched : only, NULL};
  setvbuf(stdin, NULL, _IONBF, 0);
  setvbuf(stdout, NULL, _IONBF, 0);
  setvbuf(stderr, NULL, _IONBF, 0);
  return gforth_main(5, argv, NULL);
}

/*
 * Goes on after the engine was stopped by an access outside the memory: Gforth
 * throws `code`, as `gforth_go' does after a signal, whose stacks these are.
 * After many faults in a row that reach no handler the run ends, with a number
 * beside those of page.fs.
 */
extern UCell gforth_traps;
EMSCRIPTEN_KEEPALIVE int resume(int code) {
  if (gforth_traps++ > 1000) return 5 << 24;
  static Cell data[24], returns[16];
  static Float floats[1];
  data[15] = code;
  gforth_RP = returns + 16;
  if (saved_rp > gforth_UP->sp0 && saved_rp < gforth_UP->rp0) {
    gforth_RP = saved_rp;
    /* A return address points behind the call. */
    *--gforth_RP = (Cell)(saved_ip + 1);
  }
  gforth_SP = data + 15;
  gforth_FP = floats;
  return gforth_go(gforth_UP->throw_entry);
}

/* The two stacks after a run, their ends for the worker to read. */
EMSCRIPTEN_KEEPALIVE Cell *stack_top(void) { return gforth_SP; }
EMSCRIPTEN_KEEPALIVE Cell *stack_base(void) { return gforth_main_UP->sp0; }
EMSCRIPTEN_KEEPALIVE Float *float_top(void) { return gforth_FP; }
EMSCRIPTEN_KEEPALIVE Float *float_base(void) { return gforth_main_UP->fp0; }
