/*
 * `abort` in place of the C library's, which leaves out the program's own handler of SIGABRT. The
 * linker takes this file from its archive only for a program that calls `abort` and has no function
 * of that name. `raise` is weak: a program that sets no handler is linked without the library's
 * signals, and may have a function `signal` of its own.
 */
#include <signal.h>
#include <stdlib.h>

__attribute__((weak)) int raise(int);

_Noreturn void abort(void) {
  static int again;
  if (raise && !again++)
    raise(SIGABRT);
  __builtin_trap();
}
