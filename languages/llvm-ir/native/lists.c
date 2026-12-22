// The values of a `...' passed on to the C library, as a program's own `log' does.
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

__attribute__((noinline)) static void say(const char *format, ...) {
  va_list values, again;
  va_start(values, format);
  va_copy(again, values);
  char text[80];
  int length = vsnprintf(text, sizeof text, format, values);
  va_end(values);
  printf("%d %zu: ", length, strlen(text));
  vfprintf(stdout, format, again);
  va_end(again);
}
__attribute__((noinline)) static int read(const char *text, const char *format, ...) {
  va_list places;
  va_start(places, format);
  int found = vsscanf(text, format, places);
  va_end(places);
  return found;
}

int main(void) {
  say("%d %s %.2f %ld %c|%*d\n", 3, "words", 2.5, 5000000000L, 'x', 5, 42);
  say("no values\n");
  int number;
  double half;
  char word[10];
  int found = read("12 0.5 end", "%d %lf %9s", &number, &half, word);
  say("%d %d %g %s\n", found, number, half, word);
}
