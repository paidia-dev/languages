# Circles that ride on circles can draw any outline: Fourier's idea.
from manim import *

LETTER = "π"  # Any letter without a hole: S, Z, ω
CIRCLES = 30  # What is left of it with 5?

config.background_color = "#10141f"


class Fourier(Scene):
    """Circles that ride on each other draw a letter."""

    def construct(self):
        letter = Text(LETTER, font="serif").set(height=6)[0]
        dots = [letter.point_from_proportion(i / 500) for i in range(500)]
        # How large each circle is, and how often it turns.
        sizes = np.fft.fft([x + y * 1j for x, y, _ in dots]) / 500
        turns = np.fft.fftfreq(500, 1 / 500)
        largest = np.argsort(-abs(sizes))[:CIRCLES]
        time = ValueTracker()

        def arms():
            angles = TAU * turns[largest] * time.get_value()
            steps = sizes[largest] * np.exp(1j * angles)
            joints = [complex_to_R3(z) for z in np.cumsum([0, *steps])]
            return VGroup(
                VGroup(Circle(abs(step), stroke_width=2).shift(a), Line(a, b))
                for step, a, b in zip(steps, joints, joints[1:])
            )

        Circle.set_default(color=BLUE)
        machine = always_redraw(arms)
        pen = TracedPath(lambda: machine[-1][1].get_end())
        self.add(machine, pen.set_stroke(YELLOW, 8))
        self.play(time.animate(run_time=10, rate_func=linear).set_value(1))
        self.play(FadeOut(machine))
        self.wait()
