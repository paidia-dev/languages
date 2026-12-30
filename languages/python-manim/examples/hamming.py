# Seven bits travel, and one flips. Three circles find it and mend it.
from manim import *

MESSAGE = 1, 0, 1, 1
BROKEN = 5  # The bit that flips on the way: 1 to 7

config.background_color = "#10141f"


class Hamming(Scene):
    """Three circles count their ones, and find the one wrong bit."""

    def construct(self):
        # Bit 5 lies in the circles 1 and 4, since 5 = 1 + 4.
        middles = dict(zip([1, 2, 4], compass_directions(3, 1.2 * UP)))
        bits = dict(zip([3, 5, 6, 7], MESSAGE))

        def odd():
            """The circles that have an odd number of ones."""
            ones = {k: sum(bits[n] for n in bits if n & k) for k in middles}
            return [k for k in middles if ones[k] % 2]

        def tell(words, change):
            self.add_subcaption(words, duration=change.run_time + 2)
            self.play(change)
            self.wait(2)

        bits |= dict.fromkeys(middles, 0) | dict.fromkeys(odd(), 1)
        circles = {k: Circle(1.9, BLUE).shift(middles[k]) for k in middles}
        digits = {}
        for n, bit in bits.items():
            place = 1.3 * sum(middles[k] for k in middles if n & k)
            digits[n] = Integer(bit, font_size=64).move_to(place)

        self.play(*map(Create, circles.values()))
        message = VGroup(digits[n] for n in [3, 5, 6, 7])
        tell("Four bits are the message.", Write(message))
        checks = VGroup(digits[k] for k in middles)
        tell("Three more make the ones in each circle even.", Write(checks))
        bits[BROKEN] ^= 1
        flip = digits[BROKEN].animate.set_value(bits[BROKEN])
        tell("On the way, one of the seven flips.", flip)
        red = VGroup(circles[k] for k in odd())
        fill = red.animate.set_fill(RED, 0.4)
        tell("Which circles have an odd number of ones now?", fill)
        wrong = sum(odd())
        look = Circumscribe(digits[wrong], Circle, run_time=3)
        tell("One bit lies in just these circles. It is the wrong one.", look)
        digits[wrong].set_value(1 - bits[wrong]).set_color(GREEN)
        calm = red.animate.set_fill(opacity=0)
        tell("Flipped back, it makes them even again.", calm)
