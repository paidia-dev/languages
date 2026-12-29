// A fax does not send each dot. It sends how many alike follow each
// other. Type a line of dots and Xs, and count what that saves.
#include <functional>
#include <iostream>
#include <print>
#include <ranges>
#include <string>

int main() {
  for (std::string line; std::getline(std::cin, line);) {
    for (auto run : line | std::views::chunk_by(std::ranges::equal_to{}))
      std::print("{}{} ", run.size(), run.front());
    std::println();
  }
}
