// Recursion, function pointers, a switch, `goto`, a union, a jump out of a call, and a signal.
#include <setjmp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>

typedef int step(int);
static int twice(int n) { return 2 * n; }
static int less(int n) { return n - 1; }
static jmp_buf back;

static void fall(int n) {
  if (n == 0) longjmp(back, 5);
  fall(n - 1);
}
static void aborted(int number) {
  printf("signal %d\n", number);
  exit(3);
}
__attribute__((noinline)) static const char *name(int n) {
  switch (n) {
    case 0: return "zero";
    case 1: return "one";
    case 2: return "two";
    case 7: return "seven";
    default: return n < 0 ? "negative" : "many";
  }
}
static int ackermann(int m, int n) {
  if (m == 0) return n + 1;
  return ackermann(m - 1, n == 0 ? 1 : ackermann(m, n - 1));
}

int main(void) {
  step *steps[] = {twice, less, twice};
  int n = 3;
  for (int i = 0; i < 3; i++) n = steps[i](n);
  printf("%d\n", n);
  for (int i = -1; i < 9; i += 2) printf("%s ", name(i));
  puts("");
  printf("%d\n", ackermann(2, 5));
  union { float f; unsigned u; } bits = {.f = 1.5f};
  printf("%x\n", bits.u);
  int code = setjmp(back);
  if (code == 0) fall(10);
  printf("back with %d\n", code);
  int i = 0;
again:
  if (++i < 5) goto again;
  printf("%d\n", i);
  signal(SIGABRT, aborted);
  abort();
}
