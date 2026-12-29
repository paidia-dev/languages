// Three mistakes in one line. Point at each: clang knows what helps.
#include <stdio.h>

int main(void) {
  int seconds = 499;
  pritnf("Sunlight needs %s seconds to the Earth.\n", seconds)
}
