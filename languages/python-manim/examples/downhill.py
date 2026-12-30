# A ball rolls downhill into a valley. This is how machines learn.
from manim import *

START = 1.9, 1.9  # From (-1.9, 1.9) it ends in another valley.

config.background_color = "#10141f"


def height(x, y):
    hills = np.sin(1.8 * x) * np.cos(1.4 * y)
    return 0.14 * (x**2 + y**2) + 0.5 * hills


def slope(x, y, d=0.01):
    """How steeply the ground rises along x and along y."""
    along_x = height(x + d, y) - height(x - d, y)
    along_y = height(x, y + d) - height(x, y - d)
    return np.array([along_x, along_y]) / (2 * d)


class Downhill(ThreeDScene):
    """A ball rolls into a valley, and leaves a mark four times a second."""

    def construct(self):
        self.set_camera_orientation(
            phi=0.85, theta=-1.2, zoom=1.35, frame_center=0.6 * OUT
        )
        self.add(SunLight([-3, -2, 5]), AmbientLight(intensity=0.35))
        area = (-2.5, 2.5), (-2.5, 2.5)
        ground = Surface(lambda x, y: [x, y, height(x, y)], *area)
        colors = [(BLUE_E, -0.4), (TEAL_D, 0.2), (GOLD_C, 1.2)]
        ground.set_fill_by_value(ThreeDAxes(), colors)
        ball = Sphere(radius=0.13).set_color(RED)
        ball.move_to([*START, height(*START) + 0.13])
        ground.set_material(Material(roughness=0.7))
        ball.set_material(Material(roughness=0.2))
        speed = np.zeros(2)

        def roll(ball, dt):
            # The slope pulls the ball, and friction slows it down.
            nonlocal speed
            place = ball.get_center()[:2]
            speed = 0.4**dt * speed - 4.3 * dt * slope(*place)
            x, y = place + dt * speed
            ball.move_to([x, y, height(x, y) + 0.13])

        self.play(Create(ground), run_time=2)
        self.play(GrowFromCenter(ball))
        self.begin_ambient_camera_rotation(rate=0.08)
        ball.add_updater(roll)
        for _ in range(40):
            self.wait(0.25)
            self.add(ball.copy().clear_updaters().scale(0.3).set_color(WHITE))
