// An auction with sealed bids: the highest wins, and pays the second
// price. So nobody gains by a bid that is not honest. A line that is no
// bid is an `Error` with its reason, and cannot be mistaken for one.
import gleam/int
import gleam/io
import gleam/list
import gleam/result
import gleam/string

const letters = ["Ada 120", "Ben 95", "Cleo a lot", "Dan 135", "Eve -5"]

type Bid {
  Bid(name: String, amount: Int)
}

fn read(letter: String) -> Result(Bid, String) {
  use #(name, rest) <- result.try(
    string.split_once(letter, " ")
    |> result.replace_error("No amount: " <> letter),
  )
  case int.parse(rest) {
    Ok(amount) if amount > 0 -> Ok(Bid(name, amount))
    Ok(_) -> Error(name <> " bids less than nothing.")
    Error(_) -> Error(name <> " bids '" <> rest <> "', which is no number.")
  }
}

pub fn main() {
  let #(bids, problems) = list.map(letters, read) |> result.partition
  list.each(list.reverse(problems), io.println)

  case list.sort(bids, fn(a, b) { int.compare(b.amount, a.amount) }) {
    [first, second, ..] ->
      io.println(
        first.name <> " wins and pays " <> int.to_string(second.amount) <> ".",
      )
    _ -> io.println("Too few bids.")
  }
}
