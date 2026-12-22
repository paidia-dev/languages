/* What only a machine with 64-bit pointers does: numbers in them, and C's types as such a one has them. */
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

union value {
  char *text;
  long number;
  double real;
};
struct entry {
  char kind;
  union value value;
  struct entry *next;
  unsigned flags : 3, count : 20;
};

static __attribute__((noinline)) long number(union value v) { return v.number; }
static __attribute__((noinline)) void *hidden(void *p) { return p; }
static __attribute__((noinline)) int same(const struct entry *a, const struct entry *b) {
  return memcmp(a, b, sizeof *a) == 0;
}
static int by_number(const void *a, const void *b) {
  long x = ((const struct entry *)a)->value.number, y = ((const struct entry *)b)->value.number;
  return (x > y) - (x < y);
}

int main(void) {
  printf("%ld %zu %zu\n", (long)hidden((void *)-5), sizeof(struct entry), sizeof(struct tm));
  uintptr_t hash = 0xcbf29ce484222325u;
  for (int i = 0; i < 10; i++)
    hash = (uintptr_t)hidden((void *)((hash ^ i) * 0x100000001b3u));
  printf("%lx\n", hash);
  int x = 7;
  uintptr_t tagged = (uintptr_t)&x | 1ul << 60;
  printf("%lu %d\n", tagged >> 60, *(int *)hidden((void *)(tagged & ~(1ul << 60))));
  printf("%ld %g\n", number((union value){.number = 5000000000}),
         ((union value){.number = number((union value){.real = 3.25})}).real);

  struct entry *all = calloc(4, sizeof *all);
  for (int i = 0; i < 4; i++)
    all[i] = (struct entry){.kind = 'a' + i, .value.number = 7 * i % 4 - (5l << 40), .count = i};
  qsort(all, 4, sizeof *all, by_number);
  for (int i = 0; i < 4; i++)
    printf("%c%ld%s", all[i].kind, all[i].value.number + (5l << 40), i == 3 ? "\n" : " ");
  struct entry copy = all[1];
  memcpy(&copy, &all[1], sizeof copy);
  printf("%d %d\n", same(&copy, &all[1]), same(&copy, &all[2]));

  div_t d = div(-17, 5);
  ldiv_t l = ldiv(-17000000000, 5000000000);
  printf("%d %d %ld %ld\n", d.quot, d.rem, l.quot, l.rem);
  errno = 0;
  strtol("99999999999999999999", 0, 10);
  printf("%d %d\n", errno == ERANGE, errno);
  time_t day = 86400l * 365;
  struct tm *at = gmtime(&day);
  char text[40];
  printf("%zu %s\n", strftime(text, sizeof text, "%Y-%m-%d", at), text);
  free(all);
  return 0;
}
