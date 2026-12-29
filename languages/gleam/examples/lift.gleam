// A lift must not move with its
// doors open. Here the types see
// to that: take out a line `|>
// shut`, and the program is
// refused.
import gleam/io
import gleam/string

pub type Open

pub type Shut

pub type Lift(doors) {
  Lift(floor: Int)
}

fn ride(_: Lift(Shut), to floor: Int) -> Lift(Shut) {
  draw(floor, "[||]")
}

fn open(lift: Lift(Shut)) -> Lift(Open) {
  draw(lift.floor, "[  ]")
}

fn shut(lift: Lift(Open)) -> Lift(Shut) {
  draw(lift.floor, "[||]")
}

fn draw(floor: Int, lift: String) -> Lift(doors) {
  let others = string.repeat(" .  ", _)
  io.println(others(floor) <> lift <> others(5 - floor))
  Lift(floor)
}

pub fn main() {
  Lift(0)
  |> open
  |> shut
  |> ride(to: 4)
  |> open
  |> shut
  |> ride(to: 1)
  |> open
}
