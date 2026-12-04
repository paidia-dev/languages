#set page(width: 16cm, height: auto, margin: 1.5cm)
#set heading(numbering: "1.")

= Typst in the browser

Typst is a markup language for documents. This page was typeset
by the compiler running in your browser.

== What it does

- Headings, *emphasis* and _italics_ are plain markup.
- Lists nest:
  - like this
  - and this
+ Numbered lists use a plus.
+ The outline tab shows the headings.

== Code in the markup

#let name = "world"
Hello, #name! Two plus two is #(2 + 2).
