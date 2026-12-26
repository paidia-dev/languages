// The design of a letter: `#show: letter.with(…)` gives it the rest of the document.
#let letter(from: none, body) = {
  set page(width: 14cm, height: auto, margin: 1.5cm)
  align(right, emph(from))
  body
}
