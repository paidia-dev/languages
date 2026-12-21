#include <iostream>
#include <numbers>
#include <variant>
#include <vector>

struct Circle {
  double radius;
};
struct Rectangle {
  double width, height;
};
using Shape = std::variant<Circle, Rectangle>;

// One function for each kind of shape.
template <typename... Functions> struct Overloaded : Functions... {
  using Functions::operator()...;
};

double area(const Shape &shape) {
  return std::visit(
      Overloaded{
          [](const Circle &c) { return std::numbers::pi * c.radius * c.radius; },
          [](const Rectangle &r) { return r.width * r.height; },
      },
      shape);
}

int main() {
  std::vector<Shape> shapes{Circle{1}, Rectangle{2, 3}, Circle{0.5}};
  double total = 0;
  for (const Shape &shape : shapes) {
    std::cout << area(shape) << '\n';
    total += area(shape);
  }
  std::cout << "in all " << total << '\n';
}
