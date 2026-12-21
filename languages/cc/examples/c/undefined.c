#include <stdio.h>

/* One step too many: `<=` reads past the end of the array. */
int sum(int count, const int numbers[static count]) {
  int total = 0;
  for (int i = 0; i <= count; i++)
    total += numbers[i];
  return total;
}

int main(void) {
  int days[] = {31, 28, 31, 30};
  int total = 0;
  for (int month = 0; month <= 4; month++) {
    total += days[month];
    printf("%d days after month %d\n", total, month + 1);
  }
  printf("%d\n", sum(4, days));
}
