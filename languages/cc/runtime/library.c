/*
 * Functions in place of the libraries' own, for what would end a program without a word, or never:
 * a wait for a thread, a damaged heap, an array written past its end. They say so by
 * `__playground_stop` (ubsan.c).
 */
#include <errno.h>
#include <stdint.h>
#include <time.h>
#include <wasi/libc.h>

_Noreturn void __playground_stop(const char *message);

static _Noreturn void never(void) {
  __playground_stop("this waits for another thread, and there are none here: it would never end");
}

/*
 * What a mutex, a condition variable or a semaphore waits by, until `*address` is no longer
 * `value`. There is no other thread to change it: a wait ends with its time, or never.
 */
int __wasilibc_futex_wait(volatile int *address, int value, clockid_t clock,
                          const struct timespec *until, unsigned flags) {
  if (*address != value)
    return -EWOULDBLOCK;
  if (!until)
    never();
  int absolute = flags & __WASILIBC_FUTEX_TIMESPEC_ABSOLUTE;
  int error = clock_nanosleep(clock, absolute ? TIMER_ABSTIME : 0, until, 0);
  return error ? -error : -ETIMEDOUT;
}
int __wasilibc_futex_wake(volatile int *, int, unsigned) { return 0; }

/*
 * The waits without a time of `std::atomic`, a semaphore, a latch and a barrier: libc++'s
 * `__atomic_wait_native<8>` and `__atomic_wait_global_table`, which look at the value again and
 * again. The linker puts these in their place (`--wrap`, ../toolchain.ts).
 */
_Noreturn void wait_native(const void *, const void *)
    __asm__("__wrap__ZNSt3__220__atomic_wait_nativeILm8EEEvPKvS2_");
_Noreturn void wait_native(const void *, const void *) { never(); }
_Noreturn void wait_global_table(const void *, long long)
    __asm__("__wrap__ZNSt3__226__atomic_wait_global_tableEPKvx");
_Noreturn void wait_global_table(const void *, long long) { never(); }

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
