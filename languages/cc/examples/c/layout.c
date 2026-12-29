// A buoy reports the sea. The order of its numbers decides how many
// bytes are empty, because a double starts at a multiple of 8.
// "Memory layout" draws both structs.
#include <stdint.h>
#include <stdio.h>

struct careless {
  char state;
  double depth;
  char battery;
  int32_t wave;
};

struct careful {
  double depth;
  int32_t wave;
  char state, battery;
};

int main(void) {
  // A million of n bytes are n MB.
  printf("A million careless reports: %zu MB\n", sizeof(struct careless));
  printf("A million careful reports:  %zu MB\n", sizeof(struct careful));
}
