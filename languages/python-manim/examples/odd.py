# 1 + 3 + 5 + 7: why do the odd numbers always add up to a square?
from manim import *

ROWS = 7

config.background_color = "#10141f"


class OddNumbers(Scene):
    """Each odd number bends in the middle and makes a square larger."""

    def construct(self):
        Square.set_default(side_length=0.4, fill_opacity=0.9)
        colors = color_gradient([BLUE_C, GREEN_C, YELLOW_C, RED_C], ROWS)
        rows = VGroup(
            VGroup(Square(color=color) for _ in range(2 * k + 1))
            .arrange(buff=0.08)
            .move_to([-3.4, 2.8 - 0.72 * k, 0])
            for k, color in enumerate(colors)
        )
        self.play(LaggedStartMap(FadeIn, rows, lag_ratio=0.2), run_time=2)

        total = VMobject()
        for k, row in enumerate(rows):
            corner = np.array([1.6, -1.52, 0]) + 0.48 * k * UR
            # The left half stays level, and the right half hangs down.
            bend = [
                cell.animate(path_arc=-PI / 3 if i > k else 0).move_to(
                    corner + 0.48 * abs(i - k) * (DOWN if i > k else LEFT)
                )
                for i, cell in enumerate(row)
            ]
            self.play(*bend, run_time=1.2)
            self.remove(total)
            odds = " + ".join(str(2 * i + 1) for i in range(k + 1))
            total = MathTex(f"{odds} = {k + 1}^2").move_to(2.8 * DOWN)
            self.add(total)
        self.play(rows.animate.move_to(0.6 * UP), total.animate.scale(1.3))
        self.wait(2)
