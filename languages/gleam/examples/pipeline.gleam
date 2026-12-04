import gleam/int
import gleam/io
import gleam/list
import gleam/result
import gleam/string

// Parses each word as a number and keeps the ones that are.
fn numbers(text: String) -> List(Int) {
  text
  |> string.split(" ")
  |> list.filter_map(int.parse)
}

fn half(n: Int) -> Result(Int, String) {
  case n % 2 {
    0 -> Ok(n / 2)
    _ -> Error(int.to_string(n) <> " is odd")
  }
}

pub fn main() {
  let parsed = numbers("4 eight 12 x 7")
  io.println(string.join(list.map(parsed, int.to_string), ", "))

  // `try` stops at the first `Error`.
  let halves = list.try_map(parsed, half)
  case halves {
    Ok(values) -> io.println(string.inspect(values))
    Error(message) -> io.println("failed: " <> message)
  }

  let doubled = result.map(half(10), fn(n) { n * 2 })
  io.println(string.inspect(doubled))
}
