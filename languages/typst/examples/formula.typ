// Pythagoras in two pictures: the same frame, the same four
// triangles. What they leave free must be the same area.
#let a = 1.4cm
#let b = 2.8cm
#set page(width: 13cm, height: auto, margin: 1cm, fill: rgb("#fffaf0"))
#set polygon(fill: rgb("#e76f51"), stroke: 1pt + white)

#let frame(..triangles, words) = square(
  size: a + b, inset: 0pt, fill: rgb("#a8dadc"),
  triangles.pos().map(corners => place(polygon(..corners))).join() + words,
)
#let (o, e) = (0cm, a + b)

#grid(
  columns: 2, column-gutter: 1fr,
  frame(
    ((o, o), (a, o), (o, b)), ((a, o), (e, o), (e, a)),
    ((e, a), (e, e), (b, e)), ((o, b), (b, e), (o, e)),
    align(center + horizon, $ c^2 $),
  ),
  frame(
    ((o, o), (b, o), (b, a)), ((o, o), (b, a), (o, a)),
    ((b, a), (e, a), (e, e)), ((b, a), (e, e), (b, e)),
    place(dx: b + 0.5cm, dy: 0.4cm, $ a^2 $) + place(dx: 1.2cm, dy: a + 1.1cm, $ b^2 $),
  ),
)
$ a^2 + b^2 = c^2 quad "or" quad c = sqrt(a^2 + b^2) $
