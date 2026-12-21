#include <stdio.h>

int main(void) {
  constexpr int last = 5;
  for (int n = 1; n <= last; n++)
    printf("%d squared is %d\n", n, n * n);
}
