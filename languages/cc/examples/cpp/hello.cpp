#include <print>
#include <ranges>

int main() {
  for (int n : std::views::iota(1, 6))
    std::println("{} squared is {}", n, n * n);
}
