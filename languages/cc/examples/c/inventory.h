#pragma once
#include <stddef.h>

struct item {
  char name[16];
  int count;
  double price;
};

double worth(size_t n, const struct item items[n]);
