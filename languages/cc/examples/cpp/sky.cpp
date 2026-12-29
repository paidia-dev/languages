#include "sky.hpp"
#include <print>

// East is on the left, as when you look up. The brightest get names.
void draw(const std::vector<Star>& stars) {
  for (int row = 0; row < 15; row++) {
    std::vector<std::string> line(24, " ");
    for (const auto& [name, east, north, magnitude] : stars)
      if (row == static_cast<int>((9 - north) * 0.8))
        line[static_cast<int>((90 - east) * 2)] =
            magnitude < 1 ? "★ " + name : "●";
    for (const auto& place : line) std::print("{}", place);
    std::println();
  }
}
