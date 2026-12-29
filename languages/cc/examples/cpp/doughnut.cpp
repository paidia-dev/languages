// A glazed doughnut in the light of a lamp: move the lamp!
#include <algorithm>
#include <cmath>
#include <print>

struct Vec {
  double x, y, z;
  Vec operator+(Vec v) { return {x + v.x, y + v.y, z + v.z}; }
  Vec operator*(double k) { return {x * k, y * k, z * k}; }
  double operator*(Vec v) { return x * v.x + y * v.y + z * v.z; }
  Vec tilted() { return {x, (y - z) * 0.7, (y + z) * 0.7}; }
};

int main() {
  Vec lamp = Vec{-4, 5, -8}.tilted(), ahead = Vec{0, 0, 1}.tilted();
  const char* shades[] = {"░", "▒", "▓", "█"};
  for (double y = 1.3; y > -1.3; y -= 0.21, std::println())
    for (double x = -1.45; x < 1.45; x += 0.088) {
      // Go ahead from the eye until the dough is there.
      Vec p = Vec{x, y, -2}.tilted(), out{};
      double away = 1;
      for (int step = 0; step < 30 && away > 0.01; step++) {
        double ring = std::hypot(p.x, p.y);
        out = {p.x - p.x / ring, p.y - p.y / ring, p.z};
        away = std::sqrt(out * out) - 0.45;
        p = p + ahead * away;
      }
      int light = std::clamp(out * lamp + 1, 0.0, 3.0);
      if (away > 0.01) std::print(" ");
      else std::print("\033[{}m{}\033[m", p.z < 0 ? 35 : 33, shades[light]);
    }
}
