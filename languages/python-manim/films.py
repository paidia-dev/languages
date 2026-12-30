"""Shows the scenes of a program that imports ManimGX, for the runner of the Python package (languages/python/runner.py).

`show(main, cell)` records each scene that the module `main` defines, in the program's order, and hands it to the
run as an item of the kind `KIND`, which `./render.ts` draws. ManimGX has no graphics device here, so what it
records is a take: each shape once, then what each picture has of them, for its own player to draw.

`take()` and `put()` move what a program sets up in ManimGX, for several programs may be under way: the runner calls
them as it exchanges two.

A scene that goes on for ever, or for hours, is cut (`_Recording`), and a sentence says so.
"""

import asyncio
import base64
import json
import time
import types
import weakref
import zlib

import _paidia_display
from manimgx import Mobject, Scene, caches
from manimgx.config import Config, config
from manimgx.rendering.film import Cut

KIND = "application/vnd.python-manim.film+json"

# The longest film, and the longest that the recording of one may take, in seconds: the run's own limit begins again with
# each scene, and is 20 (modules/languages/_python/package.nix).
_LONGEST = 180
_PATIENCE = 14
# The largest film, and all of a run, in bytes: a message holds 16 M characters, and a run shows 32 M (the framework's
# docs/protocol.md). These are written in base64, four characters for three bytes.
_LARGEST = 11_000_000
_ALL = 22_000_000

# The scenes that were shown: a cell of a notebook shows those that it defines.
_shown = weakref.WeakSet()
# Files whose lines are not the reader's.
_HIDDEN = __file__, Scene.construct.__code__.co_filename.removesuffix("scene.py")


def _seconds(seconds):
    """A length in words: "1 minute 5 seconds", "2.5 seconds"."""
    minutes, rest = divmod(round(seconds, 1), 60)
    parts = [(int(minutes), "minute"), (rest, "second")]
    said = [f"{count:g} {unit}{'' if count == 1 else 's'}" for count, unit in parts if count]
    return " ".join(said) or "0 seconds"


def _without_manim(tb):
    """A traceback without the lines of ManimGX."""
    if tb is None:
        return None
    rest = _without_manim(tb.tb_next)
    if tb.tb_frame.f_code.co_filename.startswith(_HIDDEN):
        return rest
    return types.TracebackType(rest, tb.tb_frame, tb.tb_lasti, tb.tb_lineno)


class _Recording:
    """The film of a scene."""

    def __init__(self, scene, room):
        self.packed = zlib.compressobj()
        self.parts = []
        self.size = 0
        self.room = min(room, _LARGEST)
        # Why it was cut, in the middle of a sentence.
        self.cut = None
        # The end of the last play that left something to see.
        self.last = 0
        self.began = time.perf_counter()
        self.scene = scene()
        self.film = self.scene.render(take=self.take, plays=self.played)
        self.add(self.packed.flush())

    @property
    def seconds(self):
        film = self.scene.film
        return min(film.frame_count / float(film.fps), _LONGEST)

    def add(self, part):
        self.parts.append(part)
        self.size += len(part)

    def take(self, data):
        self.add(self.packed.compress(data))
        self.look()

    def played(self, *_):
        if self.scene.mobjects:
            self.last = self.seconds
        self.look()

    def look(self):
        """Ends a film that is too much."""
        # The end of the film comes as another part.
        if self.cut is not None or not hasattr(self.scene, "film"):
            return
        if self.seconds >= _LONGEST:
            self.cut = "a film is at most that long here"
        elif time.perf_counter() - self.began > _PATIENCE:
            self.cut = f"to record so much took {_PATIENCE} seconds"
        elif self.size > self.room:
            self.cut = "what comes after is more than a page can take"
        if self.cut is not None:
            raise Cut


def _said(text, number):
    _paidia_display.emit("item", json.dumps({"kind": "text/x-ansi", "id": f"films-{number}", "data": {"stream": "stderr", "text": f"{text}\n"}}))


def _is_scene(value, main):
    """Whether a program defines a scene by `value`: one that shows something of its own."""
    return (
        isinstance(value, type)
        and issubclass(value, Scene)
        and value.__module__ == main.__name__
        and value.construct is not Scene.construct
        and value not in _shown
    )


def _is_manim(value):
    """Whether a program has `value` from ManimGX: the module, or what is in it."""
    of = value if isinstance(value, types.ModuleType | type | types.FunctionType) else type(value)
    name = of.__name__ if isinstance(of, types.ModuleType) else of.__module__
    return isinstance(name, str) and name.partition(".")[0] == "manimgx"


async def show(main, cell):
    """Records the scenes that `main` defines, and hands each to the run."""
    values = list(vars(main).values())
    scenes = []
    for value in values:
        if _is_scene(value, main) and value not in scenes:
            scenes.append(value)
    if not scenes and not cell and any(map(_is_manim, values)):
        _said("The program defines no scene to show: that is a class of `Scene` with a method `construct`.", 0)
    room = _ALL
    for number, scene in enumerate(scenes, 1):
        name = scene.__name__
        if room <= 0:
            _said(f"{name} and the scenes after it are not shown: a page cannot take more.", number)
            return
        # The reader's Stop is heard here, and the run's time begins again.
        _paidia_display.emit("step", f"the scene {name}")
        await asyncio.sleep(0)
        _shown.add(scene)
        try:
            recording = _Recording(scene, room)
        except Exception as error:
            raise error.with_traceback(_without_manim(error.__traceback__))
        room -= recording.size
        _paidia_display.emit("item", json.dumps(_item(name, scene, recording)))
        if recording.cut is not None:
            _said(f"{name} is cut after {_seconds(recording.seconds)}: {recording.cut}.", number)


def _item(name, scene, recording):
    film = recording.film
    # The first paragraph that the scene says of itself, if it does.
    said = " ".join((vars(scene).get("__doc__") or "").strip().partition("\n\n")[0].split())
    alt = f"{name}, an animation of {_seconds(recording.seconds)}{f': {said}' if said else ''}"
    alt += "" if alt.endswith((".", "!", "?")) else "."
    return {
        "kind": KIND,
        "data": {
            "alt": alt,
            "seconds": recording.seconds,
            "last": recording.last,
            "width": config.pixel_width,
            "height": config.pixel_height,
            "take": base64.b64encode(b"".join(recording.parts)).decode(),
            "sound": bool(film.clips),
            "captions": [[one.start, one.end, one.text] for one in film.captions()],
        },
        # Where it is not drawn: a page that lets no package draw, a printed one.
        "text": f"{alt} It is not drawn here.",
    }


def _classes(of):
    yield of
    for one in of.__subclasses__():
        yield from _classes(one)


def take():
    """Gives what the program set up in ManimGX, and puts there what one finds at its start."""
    settings = vars(config).copy()
    vars(config).clear()
    vars(config).update(vars(Config()))
    # What `set_default` changed: a class's constructor.
    names = "__init__", "_original__init__"
    defaults = {one: [vars(one)[name] for name in names] for one in _classes(Mobject) if names[1] in vars(one)}
    for one in defaults:
        one.set_default()
    return settings, defaults


def put(settings, defaults):
    """Gives a program what `take` took."""
    vars(config).clear()
    vars(config).update(settings)
    for one, (changed, original) in defaults.items():
        one.__init__, one._original__init__ = changed, original
    if defaults:
        caches.clear()
