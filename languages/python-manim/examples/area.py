# Why is the area of a circle πr²? Cut it into rings and unroll them.
from manim import *

RINGS = 20  # The more rings, the smoother the edge.

config.background_color = "#10141f"


class Area(Scene):
    """The rings of a circle, unrolled, make a triangle."""

    def construct(self):
        width = 2 / RINGS
        colors = color_gradient([BLUE_D, TEAL_C, YELLOW_C], RINGS)

        def ring(i, bend):
            """Ring i: closed where bend is 1, and nearly straight at 0."""
            r, bend = (i + 0.5) * width, max(bend, 0.001)
            arc = Arc(r / bend, -PI / 2 - PI * bend, TAU * bend)
            lowest = 1.7 * bend - r
            arc.shift((lowest + r / bend) * UP)
            return arc.set_stroke(colors[i], 100 * width)

        rings = VGroup(ring(i, 1) for i in range(RINGS))
        self.play(LaggedStartMap(Create, rings, lag_ratio=0.1), run_time=2)
        unroll = [
            UpdateFromAlphaFunc(m, lambda m, a, i=i: m.become(ring(i, 1 - a)))
            for i, m in enumerate(rings)
        ]
        self.play(LaggedStart(*reversed(unroll), lag_ratio=0.15), run_time=8)

        base, height = Brace(rings, DOWN), DashedLine(ORIGIN, 2 * DOWN)
        self.play(GrowFromCenter(base), Create(height))
        r = MathTex("r").next_to(height)
        self.play(Write(base.get_tex(r"2 \pi r")), Write(r))
        area = MathTex(r"\tfrac{1}{2} \cdot 2 \pi r \cdot r = \pi r^2")
        self.play(Write(area.scale(1.5).shift(1.8 * UP)), run_time=2)
        self.wait(2)
