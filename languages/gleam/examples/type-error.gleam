import gleam/int
import gleam/io

pub fn main() {
  // A type error: `three` is a String, not an Int.
  let count: Int = "three"
  io.println(int.to_string(count))
}
