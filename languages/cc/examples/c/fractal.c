// A block where x and y have no bit in common. Then try instead:
// (x ^ y) % 5 == 0, or (x * x + y * y) % 13 < 4
#include <stdio.h>

bool full(int x, int y) { return (x & y) == 0; }

int main(void) {
  const char *halves[] = {" ", "▀", "▄", "█"};
  for (int y = 0; y < 32; y += 2) {
    for (int x = 0; x < 32; x++)
      fputs(halves[full(x, y) + 2 * full(x, y + 1)], stdout);
    puts("");
  }
}
