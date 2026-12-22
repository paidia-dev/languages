// A closed set of shapes, and a switch that takes them apart.
Shape[] shapes = [new Circle(1), new Square(2), new Rectangle(2, 3), new Rectangle(4, 4)];

foreach (var shape in shapes)
    Console.WriteLine($"{shape} is {Describe(shape)}, area {Area(shape):0.##}");

Console.WriteLine(Sum([1, 2, 3, 4]));

static double Area(Shape shape) => shape switch
{
    Circle { Radius: var r } => Math.PI * r * r,
    Square(var side) => side * side,
    Rectangle(var width, var height) => width * height,
    _ => throw new ArgumentException($"unknown shape {shape}"),
};

static string Describe(Shape shape) => shape switch
{
    Circle => "round",
    Rectangle(var width, var height) when width == height => "a square in disguise",
    Square or Rectangle => "straight",
    _ => "unknown",
};

// A list pattern: the first element, and the rest.
static int Sum(ReadOnlySpan<int> numbers) => numbers is [var first, .. var rest] ? first + Sum(rest) : 0;

abstract record Shape;
record Circle(double Radius) : Shape;
record Square(double Side) : Shape;
record Rectangle(double Width, double Height) : Shape;
