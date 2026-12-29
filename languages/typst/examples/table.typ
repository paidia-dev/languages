// How hot is a chilli? In thousands of Scoville units, with a bar.
#let chillies = (
  ("Sweet pepper", 0),
  ("Poblano", 1.5),
  ("Jalapeño", 5),
  ("Cayenne", 40),
  ("Bird's eye", 75),
  ("Habanero", 200),
  ("Carolina Reaper", 1640),
)

// Each quarter of a full bar is ten times as hot as the one before.
#let bar(heat) = if heat > 0 {
  let part = (10 + 25 * calc.log(heat)) * 1%
  let colour = color.mix((yellow, 100% - part), (red, part))
  rect(width: part, height: 9pt, radius: 4pt, fill: colour)
}

#set page(width: 13cm, height: auto, margin: 1cm)
#table(
  columns: (auto, auto, 1fr), align: (left, right, left + horizon),
  stroke: none, inset: 7pt,
  fill: (_, row) => if calc.odd(row) { rgb("#fff3e6") },
  table.header([*Chilli*], [*Heat*], []),
  ..chillies.map(((name, heat)) => (name, str(heat), bar(heat))).flatten(),
)
