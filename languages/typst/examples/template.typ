// The design of an invitation: `#show: invitation.with(…)` gives it
// the rest of the document.
#let invitation(when: none, where: none, colour: rgb("#2a9d8f"), body) = {
  set page(width: 12cm, height: auto, margin: 1.4cm, fill: colour.lighten(85%))
  set align(center)
  show heading: set text(21pt, fill: colour.darken(20%))
  body
  line(length: 30%, stroke: 2pt + colour)
  strong(when)
  linebreak()
  emph(where)
}
