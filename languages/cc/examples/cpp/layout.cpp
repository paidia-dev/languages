#include <cstdint>
#include <print>
#include <string>

// "Memory layout" draws what each object holds: the pointer to the table of its
// virtual functions, the members of its base, its own, and the bytes between.
class Shape {
 public:
  virtual ~Shape() = default;
  virtual double area() const = 0;

 protected:
  std::uint8_t layer = 0;
};

class Circle : public Shape {
 public:
  explicit Circle(double radius) : radius(radius) {}
  double area() const override { return filled ? 3.14159 * radius * radius : 0; }

 private:
  bool filled = true;
  double radius;
  std::string name = "circle";
};

int main() {
  const Circle circle{2};
  std::println("area {:.1f}", circle.area());
  std::println("Shape has {} bytes, Circle {}", sizeof(Shape), sizeof circle);
}
