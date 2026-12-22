import 'dart:math';

sealed class Shape {
  const Shape();
}

class Circle extends Shape {
  final double radius;
  const Circle(this.radius);
}

class Rectangle extends Shape {
  final double width, height;
  const Rectangle(this.width, this.height);
}

/// The analyzer checks that every kind of shape has its case: take one away and see.
double area(Shape shape) => switch (shape) {
  Circle(:final radius) => pi * radius * radius,
  Rectangle(:final width, :final height) => width * height,
};

String describe(Shape shape) => switch (shape) {
  Rectangle(:final width, :final height) when width == height => 'a square',
  Rectangle() => 'a rectangle',
  Circle(radius: > 10) => 'a big circle',
  Circle() => 'a circle',
};

/// A record gives two results at once.
({Shape largest, double total}) survey(List<Shape> shapes) => (
  largest: shapes.reduce((a, b) => area(a) > area(b) ? a : b),
  total: shapes.map(area).reduce((a, b) => a + b),
);

void main() {
  const shapes = [Circle(1.5), Rectangle(2, 3), Rectangle(4, 4)];
  for (final shape in shapes) {
    print('${describe(shape)} of area ${area(shape).toStringAsFixed(2)}');
  }
  final (:largest, :total) = survey(shapes);
  print(
    'The largest is ${describe(largest)}; in all ${total.toStringAsFixed(2)}',
  );
}
