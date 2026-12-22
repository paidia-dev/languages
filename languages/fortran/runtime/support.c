/*
 * What a program is linked with besides Flang's runtime: the checks and the hosts of internal
 * procedures that are passed on (../compiler/checks.cpp calls both), memory for Flang's code, what the
 * C library calls when it finds a fault, and two functions WASI lacks.
 */
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

/* Flang's runtime: "fatal Fortran runtime error(main.f90:3): …", and the end of the program. */
_Noreturn void _FortranAReportFatalUserError(const char *message, const char *file, int line);
#define FAIL(...) \
  (snprintf(message, sizeof message, __VA_ARGS__), _FortranAReportFatalUserError(message, file, line))

enum { INDEX, TARGET, SECTION, SUBSTRING, SHAPE, REMAP, DIVISION };
void playground_check(int kind, const char *file, int line, const char *name, int dim, long long a,
                      long long b, long long c, long long d, long long e) {
  char message[256];
  switch (kind) {
  case INDEX:
    FAIL("index %lld is outside dimension %d of %s, %lld:%lld", a, dim, name, b, c);
  case TARGET:
    FAIL("%s is not allocated or has no target", name);
  case SECTION: /* a:b:c, of d:e */
    if (c == 0)
      FAIL("the step of a section of %s is 0", name);
    if (c > 0 ? a > b : a < b)
      return;
    b = a + (b - a) / c * c;
    if (a < d || a > e || b < d || b > e)
      FAIL("the section %lld:%lld is outside dimension %d of %s, %lld:%lld", a, b, dim, name, d, e);
    return;
  case SUBSTRING: /* a:b, of 1:c */
    if (a <= b && (a < 1 || b > c))
      FAIL("the substring %lld:%lld is outside %s, 1:%lld", a, b, name, c);
    return;
  case SHAPE:
    if (a != b)
      FAIL("dimension %d of %s has size %lld, and that of the array it meets %lld", dim, name, a, b);
    return;
  case REMAP:
    if (a > b)
      FAIL("a pointer to %lld elements has an array of %lld as its target", a, b);
    return;
  case DIVISION:
    FAIL("a division of integers by zero");
  }
}

/* The places taken in the tables of hosts: a host gives back what was taken since it was called. */
static int *taken[1024], count;
int playground_closures(void) { return count; }
void playground_closures_end(int before) {
  while (count > before)
    *taken[--count] = 0;
}
int playground_closure(int *hosts, int slots, void *host) {
  for (int i = 0; i < slots && count < 1024; i++)
    if (!hosts[i]) {
      *(taken[count++] = &hosts[i]) = (int)host;
      return i;
    }
  _FortranAReportFatalUserError("too many calls at a time pass on the same internal procedure", 0, 0);
}

/* Memory for local arrays and what an expression makes meanwhile, by Flang's code. */
void *fortran_malloc(long long size) {
  void *memory = size > PTRDIFF_MAX ? 0 : malloc(size);
  if (!memory)
    _FortranAReportFatalUserError("there is not enough memory for a local array or an expression", 0, 0);
  return memory;
}

/* The check of the C library's `free` (modules/languages/_cc/libc.patch). */
_Noreturn void __playground_heap(void) {
  _FortranAReportFatalUserError("the heap is damaged: memory was freed twice, or written past its end", 0, 0);
}

/* The C library's start calls it: Flang names a program `main`, with the environment besides. */
extern char **environ;
int start(int, char **, char **) __asm__("main");
int __main_argc_argv(int count, char **words) { return start(count, words, environ); }

/* A file with a name of its own, for `status='scratch'`. */
int mkstemp(char *path) {
  static int files;
  snprintf(path + strlen(path) - 6, 7, "%06d", ++files);
  return open(path, O_RDWR | O_CREAT | O_EXCL, 0600);
}
