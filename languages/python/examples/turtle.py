# A hedgehog, spine by spine. How many spines does yours have?
import turtle as pen

spines = 48

# Three coats, the longest first. The pen draws each spine out and back.
for length, colour in (170, "sienna"), (150, "peru"), (128, "burlywood"):
    pen.pencolor(colour)
    pen.width(9)
    for _ in range(spines):
        pen.forward(length)
        pen.back(length)
        pen.left(360 / spines)
    pen.left(180 / spines)


def spot(x, y, size, colour):
    pen.teleport(x, y)
    pen.dot(size, colour)


spot(0, -15, 200, "bisque")
for side in (-1, 1):
    spot(side * 40, 15, 30, "black")
    spot(side * 40 + 5, 21, 10, "white")
    spot(side * 62, -30, 34, "lightpink")
spot(0, -15, 34, "black")

# A smile is a third of a circle.
pen.teleport(-28, -48)
pen.setheading(-60)
pen.pencolor("saddlebrown")
pen.width(6)
pen.circle(32, 120)
pen.hideturtle()
