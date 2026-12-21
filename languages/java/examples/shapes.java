// A sealed interface lists its cases, so the switch needs no default:
// javac checks that every shape is covered.
sealed interface Shape permits Circle, Rectangle {}

record Circle(double radius) implements Shape {}
record Rectangle(double width, double height) implements Shape {}

String describe(Shape shape) {
    return switch (shape) {
        case Circle(var radius) -> "a circle of area %.2f".formatted(Math.PI * radius * radius);
        case Rectangle(var width, var height) when width == height -> "a square of side " + width;
        case Rectangle(var width, var height) -> "a rectangle of area " + width * height;
    };
}

void main() {
    for (var shape : List.of(new Circle(1), new Rectangle(2, 3), new Rectangle(4, 4))) {
        IO.println(shape + " is " + describe(shape));
    }
}
