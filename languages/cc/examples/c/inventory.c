#include "inventory.h"

double worth(size_t n, const struct item items[n]) {
  double sum = 0;
  for (size_t i = 0; i < n; i++) sum += items[i].count * items[i].price;
  return sum;
}
