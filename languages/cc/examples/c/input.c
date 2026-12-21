#include <stdio.h>
#include <string.h>

/* Greets each name on the standard input, or the first argument if there is none. */
int main(int argc, char *argv[]) {
  char name[80];
  int greeted = 0;
  while (fgets(name, sizeof name, stdin)) {
    name[strcspn(name, "\n")] = '\0';
    printf("Hello, %s!\n", name);
    greeted++;
  }
  if (greeted == 0)
    printf("Hello, %s!\n", argc > 1 ? argv[1] : "world");
}
