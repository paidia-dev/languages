"""The matplotlib backend of the Python package's run worker (run.ts), `module://_paidia_matplotlib`.

`plt.show()` shows each open figure as an SVG image in the run's output, then closes it, as
matplotlib-inline does in a notebook, and `display` a figure that is a cell's value (runner.py). Agg's canvas is the figures' canvas, as in every
non-interactive backend; `savefig(format="svg")` draws them with matplotlib's SVG renderer, never
with Agg. The run worker sets `MPLBACKEND` to this module, so a program needs
no `matplotlib.use`. `_paidia_display.show` (runner.py) hands an image to the run.
"""

import io

import _paidia_display
from matplotlib._pylab_helpers import Gcf
from matplotlib.backend_bases import FigureManagerBase
from matplotlib.backends.backend_agg import FigureCanvasAgg

FigureCanvas = FigureCanvasAgg
FigureManager = FigureManagerBase


def display(figure):
    """Shows a figure, and closes it if it is open."""
    image = io.StringIO()
    # No date: the same figure gives the same image.
    figure.savefig(image, format="svg", metadata={"Date": None})
    _paidia_display.show(image.getvalue())
    Gcf.destroy_fig(figure)


def show(*, block=None):
    """Shows every open figure, in the order they were made, and closes them."""
    for manager in Gcf.get_all_fig_managers():
        display(manager.canvas.figure)
