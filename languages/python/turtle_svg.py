"""What Python's `turtle` draws on in a browser, which has no Tk: a canvas that becomes an SVG image (docs/plan.md L170).

modules/languages/python.nix puts this text behind CPython's own turtle.py, and the two are the module `turtle`, which
every program loads for itself (runner.py). All that a turtle does is CPython's. Here is only what turtle.py calls of Tk:
the window with its canvas, which keeps the lines, the shapes and the words in the order in which they cover each other.
What else a program asks of the canvas is an error.

The picture is shown where a window would wait for the reader (`done`, `mainloop`, `exitonclick`) or close (`bye`), and
at the end of a run that changed it since (`_show`, which runner.py calls).
"""

import itertools
import re

import _paidia_display

# Tk's names of colours are those of X11. Where the web gives a name another colour, Tk does too.
_COLORS = {}
for _line in Path(__file__).with_name("turtle-colors.txt").read_text().splitlines():
    *_parts, _name = _line.split(maxsplit=3)
    _COLORS[_name.lower()] = "#" + "".join(f"{int(part):02x}" for part in _parts)
_COLORS |= {name[4:]: color for name, color in _COLORS.items() if name.startswith("web ")}
# What XML writes in another way, or has no place for.
_XML = dict.fromkeys(range(32)) | {ord('"'): "&quot;", ord("&"): "&amp;", ord("<"): "&lt;"}


class TK:
    """What turtle.py names of tkinter besides."""

    ROUND = "round"

    class TclError(Exception):
        pass

    class PhotoImage:
        def __init__(self, file=None, **_):
            if file is not None:
                raise TK.TclError(f'a turtle shows no image files here, such as "{file}"')

        def blank(self):
            pass


class simpledialog:
    """The dialogs of `textinput` and `numinput`: the program reads a line of its input."""

    def askstring(title, prompt, **_):
        return input(f"{prompt or title} ")

    def askfloat(title, prompt, initialvalue, minvalue, maxvalue, **_):
        low, high = -math.inf if minvalue is None else minvalue, math.inf if maxvalue is None else maxvalue
        while True:
            try:
                number = float(input(f"{prompt or title} ") or initialvalue)
                if low <= number <= high:
                    return number
            except (TypeError, ValueError):
                pass
            print(f"This takes a number from {low} to {high}.")


class ScrolledCanvas:
    """The window and its canvas in one. Like Tk's it passes over an item that is gone."""

    size = None
    is_sized = has_area = is_told = False
    words = shown = ""

    def __getattr__(self, name):
        raise AttributeError(f"the canvas of a turtle has no {name} in a browser")

    def setupcanvas(self, width, height, canvwidth, canvheight):
        self.tk, self.items, self.numbers, self.bg = self, {}, itertools.count(1), "white"
        self.canvwidth, self.canvheight = canvwidth, canvheight
        self.reset()

    def _getcanvas(self):
        return self

    def ondestroy(self, destroy):
        self.screen = destroy.__self__

    # On a screen of this size turtle.py makes a window of 640 by 480.
    def win_width(self):
        return 1280

    def win_height(self):
        return 640

    def set_geometry(self, width, height, startx, starty):
        # turtle.py sets a size of its own first.
        self.is_sized, self.size = self.size is not None, (int(width), int(height))

    def winfo_width(self):
        return self.size[0]

    def winfo_height(self):
        return self.size[1]

    def title(self, text):
        self.words = "" if text == _CFG["title"] else str(text)

    def reset(self, canvwidth=None, canvheight=None, bg=None):
        """What `screensize` sets."""
        self.has_area |= bool(canvwidth or canvheight)
        self.canvwidth, self.canvheight = canvwidth or self.canvwidth, canvheight or self.canvheight
        x, y = self.canvwidth / 2, self.canvheight / 2
        self.config(bg or self.bg, (-x, -y, x, y))

    def config(self, bg=None, scrollregion=None):
        self.bg, self.area = bg or self.bg, scrollregion or self.area

    def cget(self, name):
        return {"bg": self.bg}[name]

    def winfo_rgb(self, color):
        if color.lower() not in _COLORS and not re.fullmatch("#([0-9a-fA-F]{3}){1,2}", color):
            raise TK.TclError(f'unknown color name "{color}"')

    def _pass(self, *_):
        pass

    # No image has anything to show (`TK.PhotoImage`), so none has to go below the rest.
    update = unbind = tag_unbind = focus_force = tag_lower = _pass

    def bind(self, *_):
        if not self.is_told:
            print("A turtle's drawing is a still picture here, without clicks, keys and timers.", file=sys.stderr)
        self.is_told = True

    tag_bind = after_idle = bind

    def after(self, _delay, *call):
        # Without a call it is the wait of `delay`.
        if call:
            self.bind()

    def _create(self, kind, place, **look):
        number = next(self.numbers)
        self.items[number] = {"kind": kind, "place": place, "fill": "", "outline": "", "width": 0, **look}
        return number

    def create_line(self, *place, fill, width, capstyle):
        return self._create("line", place, fill=fill, width=width)

    def create_polygon(self, place, fill, outline):
        return self._create("polygon", place, fill=fill, outline=outline)

    def create_image(self, *place, image):
        return self._create("image", place)

    def create_text(self, *place, text, anchor, fill, font):
        return self._create("text", place, text=str(text), anchor=anchor, fill=fill, font=font)

    def coords(self, number, *place):
        item = self.items.get(number, {"place": ()})
        if place:
            item["place"] = place if len(place) > 1 else place[0]
        return item["place"]

    def itemconfigure(self, number, **look):
        if other := look.keys() - {"fill", "outline", "width", "image"}:
            raise TK.TclError(f'unknown option "-{min(other)}"')
        self.items.get(number, {}).update(look)

    itemconfig = itemconfigure

    def type(self, number):
        return self.items[number]["kind"]

    def find_all(self):
        return tuple(self.items)

    def delete(self, number):
        if number == "all":
            self.items.clear()
        self.items.pop(number, None)

    def tag_raise(self, number):
        if number in self.items:
            self.items[number] = self.items.pop(number)

    def bbox(self, number):
        """The left, the top, the right and the bottom of an item. The width of words is a guess, rather too much."""
        item = self.items[number]
        xs, ys = item["place"][::2], item["place"][1::2]
        if item["kind"] != "text":
            half = item["width"] / 2
            return min(xs) - half, min(ys) - half, max(xs) + half, max(ys) + half
        size, lines = _font(item["font"])[1], item["text"].split("\n")
        width = size * max(sum(1 if c > "\u10ff" else 0.75 if c.isupper() else 0.6 for c in line) for line in lines)
        left = xs[0] - width * ("sw", "s", "se").index(item["anchor"]) / 2
        return left, ys[0] - 1.2 * size * len(lines), left + width, ys[0]

    def show(self):
        self.screen.update()
        svg = self.svg()
        if svg not in ("", self.shown):
            self.shown = svg
            _paidia_display.show(svg)

    mainloop = show

    def destroy(self):
        # Else turtle.py ends what draws next, which may be another cell of a notebook, in a window of its own.
        TurtleScreen._RUNNING = True
        self.show()

    def svg(self):
        """The picture, "" without one. It has the size that the program gives, or that of what is drawn."""
        drawn = {number: svg for number, item in self.items.items() if (svg := _svg(item))}
        if not drawn and self.bg == "white":
            return ""
        x, y = (self.area[0] + self.area[2]) / 2, (self.area[1] + self.area[3]) / 2
        sizes = [self.size] * self.is_sized + [(self.canvwidth, self.canvheight)] * self.has_area
        boxes = [(x - width / 2, y - height / 2, x + width / 2, y + height / 2) for width, height in sizes]
        if not self.is_sized:
            boxes += [(x0 - 10, y0 - 10, x1 + 10, y1 + 10) for x0, y0, x1, y1 in map(self.bbox, drawn)]
        x0, y0, x1, y1 = (pick(ends) for pick, ends in zip((min, min, max, max), zip(*boxes or [self.area])))
        size = f'width="{x1 - x0:g}" height="{y1 - y0:g}"'
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" {size} viewBox="{x0:g} {y0:g} {x1 - x0:g} {y1 - y0:g}">'
            f'<title>{(self.words or self._counted()).translate(_XML)}</title><rect x="{x0:g}" y="{y0:g}" {size} fill="{_color(self.bg)}"/>'
            f'<g fill="none" stroke-linecap="round" stroke-linejoin="round">{"".join(drawn.values())}</g></svg>'
        )

    def _counted(self):
        """The picture in words, for whoever does not see it: how many lines and dots it has, and what is written."""
        seen = [item for item in self.items.values() if item["fill"]]
        lines = [_points(item) for item in seen if item["kind"] == "line"]
        dots = sum(len(line) == 2 and line[0] == line[1] for line in lines)
        count = sum(begin != end for line in lines for begin, end in itertools.pairwise(line))
        parts = [f"{n} {what}{'s'[: n != 1]}" for n, what in ((count, "line"), (dots, "dot")) if n]
        parts += [" ".join(item["text"].split()) for item in seen if item["kind"] == "text"]
        return "A turtle's drawing: " + ", ".join(filter(None, parts)) if any(parts) else "A turtle's drawing"


_Root = ScrolledCanvas


def _color(name):
    return _COLORS.get(name.lower(), name) or "none"


def _font(font):
    """The family, the size in pixels and the style of a font of Tk's: `("Arial", 8, "bold")` or `"Arial 8 bold"`."""
    text = font if isinstance(font, str) else " ".join(map(str, font))
    family, size, style = re.match(r"\{?(.*?)\}?\s*(?:(-?\d+)[\d.]*((?:\s+[a-zA-Z]+)*))?$", text).groups()
    size = int(size or 0) or 8
    # It is in points, or below zero in pixels.
    return family.translate(_XML), size * 4 / 3 if size > 0 else -size, (style or "").lower()


def _points(item):
    return [*itertools.batched((round(place, 2) for place in item["place"]), 2)]


def _svg(item):
    """An item of the canvas, "" for one that nobody sees."""
    if not item["fill"] and not item["outline"]:
        return ""
    fill = _color(item["fill"])
    if item["kind"] == "text":
        family, size, style = _font(item["font"])
        kind = "monospace" if "cour" in family.lower() else "sans-serif"
        look = f"""font-family="'{family}', {kind}" font-size="{size:g}\""""
        look += ' font-weight="bold"' * ("bold" in style) + ' font-style="italic"' * ("italic" in style)
        anchor = {"sw": "start", "s": "middle", "se": "end"}[item["anchor"]]
        [(x, y)] = _points(item)
        return "".join(
            f'<text x="{x:g}" y="{y - size * (1.2 * i + 0.2):g}" fill="{fill}" text-anchor="{anchor}" {look}'
            f' xml:space="preserve">{line.translate(_XML)}</text>'
            for i, line in enumerate(reversed(item["text"].split("\n")))
        )
    points = f'points="{" ".join(f"{x:g},{y:g}" for x, y in _points(item))}" stroke-width="{item["width"]:g}"'
    if item["kind"] == "line":
        return f'<polyline {points} stroke="{fill}"/>'
    return f'<polygon {points} fill="{fill}" fill-rule="evenodd" stroke="{_color(item["outline"])}"/>'


def _show():
    """Shows the picture as it is at the end of a run."""
    if _Screen._root is not None:
        _Screen._root.show()


# A turtle moves at once, whatever `tracer` says. `TurtleScreen.update`, which draws what is left and the turtles, turns
# it on for as long as it works, with `True` and not a number.
TurtleScreen._tracing = property(
    lambda self: self.__dict__.get("_tracing", 0), lambda self, n: self.__dict__.update(_tracing=int(n is True))
)
# CPython's waits for a click.
_Screen.exitonclick = _Screen.mainloop
