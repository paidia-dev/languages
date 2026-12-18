enum Shape:
  case Circle(radius: Double)
  case Rectangle(width: Double, height: Double)

def area(shape: Shape): Double = shape match
  case Shape.Circle(r)       => math.Pi * r * r
  case Shape.Rectangle(w, h) => w * h

@main def shapes(): Unit =
  val all = List(Shape.Circle(1.5), Shape.Rectangle(2, 3))
  for shape <- all do println(f"$shape has area ${area(shape)}%.2f")
  println(s"in all: ${all.map(area).sum.round}")
