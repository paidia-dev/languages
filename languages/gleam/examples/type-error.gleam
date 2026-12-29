import gleam/int
import gleam/io

pub fn main() {
  // A type error: `*` is for whole numbers. Numbers with a point have
  // operators of their own, such as `*.`.
  let price = 80
  let with_tax = price * 1.19
  io.println(int.to_string(with_tax))
}
