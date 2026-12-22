// The C library's strings and memory, and `printf` with every kind of value.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct pair {
  long number;
  char *name;
  char kind;
};

static int by_number(const void *a, const void *b) {
  const struct pair *x = a, *y = b;
  return (x->number > y->number) - (x->number < y->number);
}

int main(void) {
  struct pair all[] = {{3000000000, "three", 'c'}, {-7, "seven", 'g'}, {42, "forty-two", 'q'}};
  size_t n = sizeof all / sizeof *all;
  qsort(all, n, sizeof *all, by_number);
  for (size_t i = 0; i < n; i++)
    printf("%zu %ld %-10s|%c|%5.2f\n", i, all[i].number, all[i].name, all[i].kind,
           all[i].number / 7.0);
  char *copy = malloc(strlen(all[2].name) + 5);
  sprintf(copy, "%s!%03d", all[2].name, 7);
  char *again = strdup(copy);
  printf("%s %lu %d\n", again, strlen(again), strcmp(copy, again));
  free(copy);
  free(again);
  printf("%hhd %hu %#x %lld %llu %e %g\n", (char)200, (unsigned short)70000, 255u, INT64_MIN,
         UINT64_MAX, 12345.678, 1e-5);
  char line[20];
  int length = snprintf(line, sizeof line, "%*d|%.*s", 6, 42, 3, "abcdef");
  printf("%s %d\n", line, length);
  long parsed = strtol("  -9000000000 rest", &again, 10);
  printf("%ld%s\n", parsed, again);
  memmove(line + 2, line, 8);
  printf("%.10s %d\n", line, memcmp("abc", "abd", 3) < 0);
}
