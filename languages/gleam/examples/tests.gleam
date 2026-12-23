import gleam/int
import gleam/io

// Your code: Check runs the exercise's tests on it.
pub fn total(numbers: List(Int)) -> Int {
  case numbers {
    [] -> 0
    [first, ..rest] -> first + total(rest)
  }
}

pub fn main() {
  io.println(int.to_string(total([1, 2, 3])))
}
