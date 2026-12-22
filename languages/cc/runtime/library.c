/*
 * Functions in place of the C library's, each of which ends a program there without a word: a
 * wait for a thread, a damaged heap, an array written past its end. They say so by
 * `__playground_stop` (ubsan.c).
 */
#include <errno.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <time.h>
#include <wasi/libc.h>

_Noreturn void __playground_stop(const char *message);

/*
 * What a mutex, a condition variable or a semaphore waits by, until `*address` is no longer
 * `value`. There is no other thread to change it: a wait ends with its time, or never.
 */
int __wasilibc_futex_wait(volatile int *address, int value, clockid_t clock,
                          const struct timespec *until, unsigned flags) {
  if (*address != value)
    return -EWOULDBLOCK;
  if (!until)
    __playground_stop("this waits for another thread, and there are none here: it would never end");
  int absolute = flags & __WASILIBC_FUTEX_TIMESPEC_ABSOLUTE;
  int error = clock_nanosleep(clock, absolute ? TIMER_ABSTIME : 0, until, 0);
  return error ? -error : -ETIMEDOUT;
}
int __wasilibc_futex_wake(volatile int *, int, unsigned) { return 0; }

/* The check of the C library's `malloc` and `free` (modules/languages/_cc/libc.patch). */
_Noreturn void __playground_heap(void);
_Noreturn void __playground_heap(void) {
  __playground_stop("the heap is damaged: memory was freed twice, freed without `malloc`, or "
                    "written past its end");
}

/* A function that has an array finds the value after it changed (`-fstack-protector`). */
uintptr_t __stack_chk_guard = 0xff0a000d;
_Noreturn void __stack_chk_fail(void);
_Noreturn void __stack_chk_fail(void) {
  __playground_stop("a local array was written past its end");
}

/* The program's own handler of SIGABRT comes first. */
_Noreturn void abort(void) {
  void (*handler)(int) = signal(SIGABRT, SIG_DFL);
  if (handler != SIG_DFL && handler != SIG_IGN && handler != SIG_ERR)
    handler(SIGABRT);
  __builtin_trap();
}
