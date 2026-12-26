#include "inventory.hpp"

double worth(const std::vector<Item>& items) {
  double sum = 0;
  for (const auto& [name, count, price] : items) sum += count * price;
  return sum;
}
