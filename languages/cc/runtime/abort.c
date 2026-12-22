/*
 * `abort` in place of the C library's, which leaves out the program's own handler of SIGABRT. The
 * linker takes this file from its archive only for a program that calls `abort` and has no function
 * of that name. `__playground_signal` is the library's `signal`
 * (modules/languages/_cc/libc.patch), and weak: a program that sets no handler is linked without
 * the library's signals, and may use their names for functions and variables of its own.
 */
#include <signal.h>
#include <stdlib.h>

__attribute__((weak)) typeof(signal) __playground_signal;

_Noreturn void abort(void) {
  if (__playground_signal) {
    // Taken out while it runs, so that one that calls `abort` itself ends the program.
    void (*handler)(int) = __playground_signal(SIGABRT, SIG_DFL);
    if (handler)
      handler(SIGABRT);
  }
  __builtin_trap();
}
