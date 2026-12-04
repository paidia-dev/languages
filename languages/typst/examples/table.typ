#set page(width: 14cm, height: auto, margin: 1.5cm)

#let square(n) = n * n

#table(
  columns: 3,
  inset: 6pt,
  align: (left, right, right),
  table.header([*n*], [*n²*], [*n³*]),
  ..range(1, 6).map(n => (str(n), str(square(n)), str(n * square(n)))).flatten(),
)

#show heading: set text(fill: rgb("#1a5fb4"))
= Colour and shapes

#rect(width: 100%, fill: rgb("#e5f0ff"), inset: 8pt)[
  A rectangle, drawn by `#rect`.
]
