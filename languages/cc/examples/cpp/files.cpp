// inventory.hpp, inventory.cpp and stock.txt stand beside this program.
#include <fstream>
#include <print>
#include "inventory.hpp"

int main() {
  std::ifstream file("stock.txt");
  std::vector<Item> items;
  for (Item item; file >> item.name >> item.count >> item.price;) items.push_back(item);

  for (const auto& [name, count, price] : items) std::println("{:<8}{:>4}", name, count);
  std::println("All of it is worth {:.2f}.", worth(items));
}
