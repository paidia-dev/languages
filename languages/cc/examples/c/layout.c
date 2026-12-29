#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

/* A number stands at a multiple of its size, so the order of the members
   decides how many bytes hold nothing. "Memory layout" draws them. */
struct wasteful {
  char kind;
  double time;
  char level;
  int32_t length;
};

struct compact {
  double time;
  int32_t length;
  char kind;
  char level;
};

/* Members that share one byte. */
struct permissions {
  uint8_t read : 1, write : 1, execute : 1;
};

int main(void) {
  printf("wasteful: %zu bytes, time at %zu\n", sizeof(struct wasteful),
         offsetof(struct wasteful, time));
  printf("compact: %zu bytes, time at %zu\n", sizeof(struct compact),
         offsetof(struct compact, time));
  printf("permissions: %zu byte\n", sizeof(struct permissions));
}
