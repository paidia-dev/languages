// Which notes are in D major? A scale is a pattern of steps, in half
// tones. Ask for another key or another scale in `main`.
import gleam/io
import gleam/list
import gleam/string

pub type Scale {
  Major
  Minor
  Blues
}

const notes = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
]

fn steps(scale: Scale) -> List(Int) {
  case scale {
    Major -> [2, 2, 1, 2, 2, 2]
    Minor -> [2, 1, 2, 2, 1, 2]
    Blues -> [3, 2, 1, 1, 3]
  }
}

/// The names of the notes, from `key` upwards.
fn in(scale: Scale, key: String) -> List(String) {
  let places = list.scan(steps(scale), 0, fn(place, step) { place + step })
  let #(before, from_key) = list.split_while(notes, fn(n) { n != key })
  let octave = list.append(from_key, before)
  list.index_map(octave, fn(note, i) {
    case list.contains([0, ..places], i) {
      True -> note
      False -> "·"
    }
  })
}

pub fn main() {
  list.each([#("D", Major), #("A", Minor), #("E", Blues)], fn(wish) {
    let #(key, scale) = wish
    let row = list.map(in(scale, key), string.pad_end(_, 3, " "))
    io.println(key <> " " <> string.inspect(scale))
    io.println(string.concat(row) <> "\n")
  })
}
