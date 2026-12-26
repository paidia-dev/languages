#pragma once
#include <string>
#include <vector>

struct Item {
  std::string name;
  int count;
  double price;
};

double worth(const std::vector<Item>& items);
