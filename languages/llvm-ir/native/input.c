// The standard input by `scanf`, `getchar` and `fgets`, and a pointer to each argument.
#include <stdio.h>

int main(int argc, char **argv) {
  long n;
  double x;
  char word[20], line[40];
  if (scanf("%ld %lf %19s", &n, &x, word) != 3) return 1;
  printf("%ld %.3f %s\n", n, x, word);
  while (getchar() != '\n') {}
  while (fgets(line, sizeof line, stdin)) printf("[%s]", line);
  puts("");
  for (int i = 1; i < argc; i++) printf("%s\n", argv[i]);
}
