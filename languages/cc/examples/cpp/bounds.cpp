// Why does this countdown not stop? A size is never below zero.
// Mend it: for (const auto& call : calls | std::views::reverse)
#include <iostream>
#include <ranges>
#include <string>
#include <vector>

int main() {
  std::vector<std::string> calls{"Lift-off!", "One", "Two", "Three"};
  for (std::size_t i = calls.size() - 1; i >= 0; i--)
    std::cout << calls[i] << '\n';
}
