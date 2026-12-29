import gleam/io

// Your code: Check runs the exercise's tests on it. The score of a game of
// tennis in words, from the points of the two players.
pub fn score(server: Int, receiver: Int) -> String {
  case server, receiver {
    a, b if a >= 4 && a >= b + 2 -> "game, server"
    a, b if b >= 4 && b >= a + 2 -> "game, receiver"
    a, b if a >= 4 && a > b -> "advantage, server"
    a, b if b >= 4 && b > a -> "advantage, receiver"
    a, b if a >= 3 && a == b -> "deuce"
    a, b if a == b -> call(a) <> " all"
    a, b -> call(a) <> "–" <> call(b)
  }
}

fn call(points: Int) -> String {
  case points {
    0 -> "love"
    1 -> "fifteen"
    2 -> "thirty"
    _ -> "forty"
  }
}

pub fn main() {
  io.println(score(3, 1))
}
