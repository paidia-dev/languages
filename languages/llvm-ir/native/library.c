// What the C library shares with a program: sizes, arrays of pointers, structures, `errno`.
#include <ctype.h>
#include <errno.h>
#include <limits.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

typedef struct {
  char tag;
  union {
    long number;
    void *place;
  } of;
  short all[3];
} mixed;
static mixed table[2] = {{'a', {.number = 1L << 40}, {1, 2, 3}}, {'b', {.place = table}, {4, 5, 6}}};

static int by_text(const void *a, const void *b) {
  return strcmp(*(char *const *)a, *(char *const *)b);
}

int main(int argc, char **argv) {
  printf("%zu %zu %ld %d %hd\n", sizeof(mixed), offsetof(mixed, all), table[0].of.number,
         table[1].of.place == table, table[1].all[2]);
  char *words[] = {"pear", "apple", "fig", "date"}, *key = "fig";
  qsort(words, 4, sizeof *words, by_text);
  char **found = bsearch(&key, words, 4, sizeof *words, by_text);
  printf("%s %td\n", words[0], found - words);
  mixed *copy = realloc(memcpy(malloc(sizeof table), table, sizeof table), 4 * sizeof *copy);
  memset(copy + 2, 0, 2 * sizeof *copy);
  printf("%c %hd %ld\n", copy[1].tag, copy[1].all[0], copy[3].of.number);
  char list[] = "a,b;c", *rest;
  for (char *part = strtok_r(list, ",;", &rest); part; part = strtok_r(0, ",;", &rest))
    printf("<%s>", part);
  puts("");
  errno = 0;
  long most = strtol("99999999999999999999", &rest, 10);
  printf("%d %d %d\n", most == LONG_MAX, errno == ERANGE, *rest);
  errno = 0;
  FILE *none = fopen("/no/such/file", "r");
  printf("%d %d %s\n", none == 0, errno == ENOENT, strerror(ENOENT));
  FILE *notes = fopen("notes.txt", "w+");
  fprintf(notes, "one %d\nlast", 2);
  rewind(notes);
  char line[20] = "";
  while (fgets(line, sizeof line, notes)) printf("%zu ", strlen(line));
  fseek(notes, 4, SEEK_SET);
  printf("%c %d", fgetc(notes), fclose(notes));
  printf(" %d %d\n", remove("notes.txt"), fopen("notes.txt", "r") == 0);
  ldiv_t q = ldiv(-9000000000, 7);
  div_t r = div(-17, 5);
  printf("%ld %ld %d %d %ld\n", q.quot, q.rem, r.quot, r.rem, labs(-5000000000));
  time_t t = 86400L * 365;
  char when[40];
  size_t length = strftime(when, sizeof when, "%Y-%m-%d %H:%M", gmtime(&t));
  printf("%zu %s %c\n", length, when, toupper(isalpha('q') ? 'q' : '?'));
  char *options[] = {argv[0], "-n", "12", "-v", "file", 0};
  for (int o; (o = getopt(5, options, "n:v")) != -1;) printf("%c %s\n", o, o == 'n' ? optarg : "");
  printf("%s %d\n", options[optind], argc);
}
