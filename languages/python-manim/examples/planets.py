# Tie Venus to Earth with a line, every four days for eight years.
import csv
from functools import partial

from manim import *

PAIR = "Venus", "Earth"  # The file has the other planets too.
YEARS = 8

config.background_color = "#10141f"


class Planets(Scene):
    """The lines between two planets on their orbits draw a flower."""

    def construct(self):
        with open("planets.csv") as file:
            planets = {row["name"]: row for row in csv.DictReader(file)}
        far = max(float(planets[name]["distance"]) for name in PAIR)
        days = np.linspace(0, YEARS * 365.256, 720)
        ways, dots = [], []
        for name, color in zip(PAIR, [GOLD, BLUE]):
            # Along its orbit, a circle, a planet goes evenly.
            radius = 3.6 * float(planets[name]["distance"]) / far
            turns = days / float(planets[name]["days"])
            ways.append([radius * rotate_vector(RIGHT, TAU * t) for t in turns])
            dots.append(Dot(radius=0.13, color=color, z_index=1))
            self.add(Circle(radius, color=color, stroke_width=1))
        self.add(Dot(radius=0.2, color=YELLOW, z_index=1), *dots)

        colors = color_gradient([PURPLE_B, PINK, GOLD_A], len(days))
        lines = VGroup(
            Line(*ends, color=color, stroke_width=1)
            for *ends, color in zip(*ways, colors)
        )

        def follow(dot, a, way):
            dot.move_to(way[int(a * 719)])

        orbits = [
            UpdateFromAlphaFunc(dot, partial(follow, way=way))
            for dot, way in zip(dots, ways)
        ]
        self.play(
            ShowIncreasingSubsets(lines), *orbits, run_time=14, rate_func=linear
        )
        self.wait(2)
