import gleam/float
import gleam/io
import gleam/list

pub type Shape {
  Circle(radius: Float)
  Rectangle(width: Float, height: Float)
  Triangle(base: Float, height: Float)
}

fn area(shape: Shape) -> Float {
  case shape {
    Circle(radius) -> 3.0 *. radius *. radius
    Rectangle(width, height) -> width *. height
    Triangle(base, height) -> 0.5 *. base *. height
  }
}

pub fn main() {
  let shapes = [Circle(1.0), Rectangle(3.0, 4.0), Triangle(6.0, 2.0)]

  list.each(shapes, fn(shape) { io.println(float.to_string(area(shape))) })

  let total = list.fold(shapes, 0.0, fn(sum, shape) { sum +. area(shape) })
  io.println("total = " <> float.to_string(total))
}
