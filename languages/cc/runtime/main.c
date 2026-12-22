/*
 * What calls the program's `main`, in place of the C library's own (wasi-libc's __main_void.c),
 * which leaves two cases to a trap: a `main` with the environment as its third parameter, and no
 * `main` at all.
 *
 * clang gives each form a symbol of its own: `__main_void` without parameters, `__main_argc_argv`
 * with two, `main` with three. The linker takes this file from its archive only for a program
 * that has not the first; without the second either, lld looks for `main`, and says if there is none.
 */
#include <stdlib.h>
#include <sysexits.h>
#include <wasi/api.h>

extern char **environ;
int with_environment(int, char **, char **) __asm__("main");

int __main_argc_argv(int argc, char **argv);
__attribute__((weak)) int __main_argc_argv(int argc, char **argv) {
  return with_environment(argc, argv, environ);
}

int __main_void(void);
int __main_void(void) {
  size_t argc, length;
  if (__wasi_args_sizes_get(&argc, &length) != __WASI_ERRNO_SUCCESS)
    _Exit(EX_OSERR);
  char **argv = calloc(argc + 1, sizeof *argv);
  char *text = malloc(length);
  if (!argv || !text)
    _Exit(EX_SOFTWARE);
  if (__wasi_args_get((uint8_t **)argv, (uint8_t *)text) != __WASI_ERRNO_SUCCESS)
    _Exit(EX_OSERR);
  return __main_argc_argv((int)argc, argv);
}
