// The page is not drawn as long as there is a mistake in it.
#set page(width: 12cm, height: auto, margin: 1.5cm)

= Tickets

#let price = "24.50"
Two tickets and the booking fee: #(2 * price + 3) euros.

What stands in quotes is a text: `float(price)` makes it a number.
