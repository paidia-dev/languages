// The last digit of a card's number guards the others (Luhn's check).
#include <ctype.h>
#include <stdio.h>
#include <string.h>

// From the right, each second digit counts double. 7 doubled is 14,
// and counts 1 + 4. The sum has to end in 0.
void check(const char *number) {
  int sum = 0, place = 0;
  for (size_t i = strlen(number); i-- > 0;) {
    if (!isdigit((unsigned char)number[i])) continue;
    int digit = number[i] - '0';
    if (place++ % 2) digit *= 2;
    sum += digit / 10 + digit % 10;
  }
  printf("%s: %s\n", number, sum % 10 ? "a digit is wrong" : "fine");
}

int main(int argc, char *argv[]) {
  for (int i = 1; i < argc; i++)
    check(argv[i]);
  char line[40];
  while (fgets(line, sizeof line, stdin)) {
    line[strcspn(line, "\n")] = '\0';
    check(line);
  }
}
