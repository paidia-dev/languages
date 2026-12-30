"""Runs a program for the Python package's run worker (run.ts), inside Pyodide.

`run(source, emit, stdin, ask, argv, files, session, tests, report, page)` executes the text `source`,
`main.py`, in the module `__main__`, and gives its task. What the program writes to stdout and
stderr goes to the file descriptors 1 and 2, where run.ts hands it to the program whose turn it is
(`install`). `stdin` is the text `sys.stdin` reads (`input()` too). Where it is empty and `ask` is
given, `ask()` promises each line as the program reads it, or None at the end: the program is
suspended until then (`_Asking`). `argv` (a JSON list) is the arguments after `main.py` in
`sys.argv`, `files` (a JSON list of names and texts) the files beside the code, which are in the
program's directory: `import` finds them, and `open`. The answer is None when the program ended normally, else a JSON text:
{"diagnostics": [...]}, where a diagnostic is the LSP's, at the line the exception came from.
With a `page`, `_Steps` (steps.py) tells it each step. `stop(task)` ends it.

Several programs may be under way, and one computes while others wait. There is one interpreter, so what
a program finds in it (`_Environment`) is put in before the program computes, in the place of another
program's (`_switch`). A program begins to compute in two ways: with a step of the event loop (`_Step`),
and in the middle of one, where `run_sync` suspended it (`_suspend`), as `input()`, `time.sleep` and an
`asyncio.run` inside a function do.

Without a `session` a program finds nothing of the ones before it: not their names, their modules,
their tasks, the files in its directory, what they did to the descriptors 1 and 2, or how they set up
`logging`, `warnings` and `gc.callbacks` (`_take_set_up`). The runs of a session are the cells of a
notebook (docs/plan.md L66): each goes on with what the ones before it left (`_Environment`), until
`forget(session)`, and shows the value of its last expression. Its caller runs them one after the other.

At its end a program without a session, which nobody stopped, gets what Python does at its own: its `atexit`
handlers run, and what its names hold is freed, while its output is still shown (`_Environment.finish`).

With `tests`, the text of the page's tests, the program is loaded as a module that tests import: it
is `main`, not `__main__`. Its tests run after it (checks.py), and `report` hears of each.

Top-level `await` works. A top-level `asyncio.run(x)` runs as `await x`: the
program is already inside Pyodide's event loop, which `asyncio.run` refuses.

`emit("image", svg)` receives a figure the program shows (`plt.show()`, backend.py), which
`install(backend)` makes matplotlib's backend before the first run. It also receives what a turtle drew (turtle_svg.py),
where the program shows it and at the end of a run that drew more. `emit("html", text)` receives a
cell's value that has HTML of its own (`_repr_html_`, as a table of pandas has).

A package with ManimGX (languages/python-manim) has a module that shows the scenes of a program at its end
(`_films`). It hands over whole items, `emit("item", json)`, and names what it does, `emit("step", name)`.
"""

import ast
import asyncio
import atexit
import builtins
import contextlib
import contextvars
import errno
import fcntl
import gc
import importlib
import importlib.machinery
import inspect
import io
import itertools
import json
import linecache
import logging
import os
import pathlib
import re
import shutil
import sys
import sysconfig
import time
import traceback
import types
import warnings
import weakref

import _pyodide_core
import pyodide.ffi
import pyodide.webloop
from pyodide.ffi import JsException, can_run_sync, run_sync

_FLAGS = ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
# Modules from the interpreter's own search path stay loaded between runs: the standard library
# (python314.zip, lib-dynload) and the installed packages. An extension module cannot be loaded
# twice, and a module that stays keeps the modules it imported. (sysconfig's paths are no test:
# Pyodide's begin with `//`, which no module's file does.)
_KEPT = tuple(f"{path}/" for path in sys.path if path)
# The part of the standard library that is written in Python: it can be loaded twice.
_LIBRARY = tuple(path for path in _KEPT if path.endswith(".zip/"))
# The module that holds a program's drawing, so each program loads one for itself (turtle_svg.py).
_TURTLE = "turtle"
# The module that shows the scenes of ManimGX, and its file where that library is installed.
_FILMS = "_paidia_manim"
_FILMS_FILE = f"{sysconfig.get_paths()['purelib']}/{_FILMS}.py"
# What Python has loaded before it looks at a program: no file of the program takes its place.
_FIRST = {*sys.builtin_module_names, "abc", "codecs", "encodings", "genericpath", "io", "os"}
_FIRST |= {"_collections_abc", "posixpath", "site", "stat"}
# Python and the protocol end a line at \n, \r\n or \r, unlike `str.splitlines`.
_LINE_END = re.compile(r"(?<=\n)|(?<=\r)(?!\n)")


def _lines(source):
    """The lines of `source` with their line ends."""
    return [line for line in _LINE_END.split(source) if line]


def _utf16(line, column):
    """The UTF-16 length of the first `column` characters of `line`: the protocol's column."""
    return len(line[:column].encode("utf-16-le", "surrogatepass")) // 2


def _emit(kind, data):
    """Hands what is shown to the program that computes."""
    if _inside is not None and _inside.emit is not None:
        _inside.emit(kind, data)


def _output(number, name, errors):
    """`sys.stdout` or `sys.stderr` as `python -u` makes them: each write goes out at once, through the
    file descriptor, to the program that computes (run.ts)."""
    raw = io.FileIO(number, "w", closefd=False)
    raw.name = name
    return io.TextIOWrapper(raw, "utf-8", errors, write_through=True)


def _file(number):
    """Which file a descriptor is open on: None if it is closed."""
    try:
        status = os.fstat(number)
    except OSError:
        return None
    return status.st_dev, status.st_ino


# The descriptors of the output, which all programs share, and the files they are open on.
_OUTPUTS = {number: (path, _file(number)) for number, path in ((1, "/dev/stdout"), (2, "/dev/stderr"))}


def _take_outputs():
    """Opens the descriptors 1 and 2 anew where a program changed them.

    Gives what it had there, by number: a copy of the descriptor, or None for a closed one."""
    taken = {}
    for number, (path, own) in _OUTPUTS.items():
        file = _file(number)
        if file == own:
            continue
        # A number above 2: a lower one may be free because the program closed it.
        taken[number] = None if file is None else fcntl.fcntl(number, fcntl.F_DUPFD, 3)
        opened = os.open(path, os.O_WRONLY)
        if opened != number:
            os.dup2(opened, number)
            os.close(opened)
    return taken


def _put_outputs(taken):
    """Gives a program the descriptors 1 and 2 as it left them."""
    for number, copy in taken.items():
        if copy is None:
            os.close(number)
        else:
            os.dup2(copy, number)
            os.close(copy)


def _drop_outputs(taken):
    """Closes the copies of a program that has ended."""
    for copy in taken.values():
        if copy is not None:
            with contextlib.suppress(OSError):
                os.close(copy)


def _flush():
    """Writes what the program's streams still hold, as Python does when it ends."""
    for name in "stdout", "stderr":
        # One that is closed or detached holds nothing, and one that the program made may have
        # `write` alone.
        with contextlib.suppress(AttributeError, ValueError):
            getattr(sys, name).flush()


def _library():
    """What the library ends with Python, by `id`: the finalizers of `weakref` and the handlers of `logging`."""
    handlers = getattr(sys.modules.get("logging"), "_handlerList", ())
    return {id(one): one for one in (*weakref.finalize._registry, *handlers)}


def _copies(state):
    """`state` with lists and tables of its own."""
    own = dict, list, weakref.WeakValueDictionary
    return {name: one.copy() if isinstance(one, own) else one for name, one in state.items()}


def _state(logger):
    """What a logger has now. Its cache holds for the levels of one program."""
    return {**_copies(vars(logger)), "_cache": {}}


def _blank(name):
    """What a logger has that nobody has set up."""
    return _state(logging.Logger(name))


def _get_logger(name):
    """`logging.getLogger` for every module. One that a library asks for as it is loaded stays with the library,
    also if the program made it before, to set it up."""
    if _inside is None or not _inside.loading:
        return logging.Manager.getLogger(_manager, name)
    there = _manager.loggerDict.get(name)
    logger = logging.Manager.getLogger(_manager, name)
    if logger not in _KEPT_LOGGERS:
        _KEPT_LOGGERS[logger] = _blank(name) if there is logger else _state(logger)
    return logger


# What a program sets up in `logging`, `warnings` and `gc` is kept by these modules, once for the interpreter.
# Here is what each program finds at its start, by the object that has it (`_SET_UP`); the same of the loggers
# that a library asked for as it was loaded (`_KEPT_LOGGERS`); and the lists that stay the same object (`_LISTS`).
_manager = logging.root.manager
_manager.getLogger = _get_logger
_SET_UP = {
    logging: _copies(
        {
            name: getattr(logging, name)
            for name in (
                "_handlers",
                "_levelToName",
                "_logRecordFactory",
                "_loggerClass",
                "_nameToLevel",
                "_warnings_showwarning",
                "lastResort",
                "raiseExceptions",
            )
        }
    ),
    warnings: _copies(
        {
            name: getattr(warnings, name)
            for name in (
                "_showwarnmsg_impl",
                "defaultaction",
                "filters",
                "formatwarning",
                "onceregistry",
                "showwarning",
            )
        }
    ),
    _manager: {**vars(_manager), "loggerDict": {}},
    logging.root: _state(logging.root),
}
_KEPT_LOGGERS = {one: _state(one) for one in _manager.loggerDict.values() if isinstance(one, logging.Logger)}
_LISTS = [(one, one[:]) for one in (logging._handlerList, gc.callbacks)]


def _merged(begin, before, now):
    """The state `begin` with what changed between `before` and `now`, two states of the same object."""
    return begin | {
        name: _merged_value(begin.get(name, one), before[name], one) if name in before else one
        for name, one in now.items()
    }


def _merged_value(begin, before, now):
    """The same for one value. What is new in a list stays on its side of what was there."""
    if isinstance(now, list):
        old = next((i for i, one in enumerate(now) if one in before), len(now))
        first, last = ([one for one in part if one not in before and one not in begin] for part in (now[:old], now[old:]))
        return [*first, *(one for one in begin if one in now or one not in before), *last]
    if isinstance(now, dict | weakref.WeakValueDictionary):
        return begin | {key: one for key, one in now.items() if key not in before or before[key] != one}
    return begin if now == before else now


def _place(logger):
    """Puts a library's logger among those of the program that is in, as `getLogger` does."""
    there = _manager.loggerDict.get(logger.name)
    _manager.loggerDict[logger.name] = logger
    if isinstance(there, logging.PlaceHolder):
        _manager._fixupChildren(there, logger)
    elif there is not None:
        # The program set it up before the library was loaded.
        vars(logger).update(_merged(_state(logger), _blank(logger.name), _state(there)))
    _manager._fixupParents(logger)


def _take_set_up():
    """Gives what the program set up, and puts there what one finds at its start."""
    begins = _SET_UP | _KEPT_LOGGERS
    taken = {one: {name: vars(one).get(name, state[name]) for name in state} for one, state in begins.items()}
    lists = [one[:] for one, _ in _LISTS]
    for one, state in begins.items():
        vars(one).update(_copies(state))
    for one, begin in _LISTS:
        one[:] = begin
    for logger in _KEPT_LOGGERS:
        _place(logger)
    return taken, lists


def _put_set_up(taken, lists):
    """Gives a program what it had set up, and the loggers of the libraries that were loaded meanwhile."""
    for one, state in taken.items():
        vars(one).update(state)
    for (one, _), own in zip(_LISTS, lists, strict=True):
        one[:] = own
    for logger in _KEPT_LOGGERS:
        if logger not in taken:
            _place(logger)


def _forget_shown():
    """Ends what the modules noted of the warnings they have shown to another program.

    A module looks there before it looks at the filters, until these change, as they do here, to the same ones."""
    with warnings.catch_warnings(module=warnings):
        pass


def _look():
    """What is set up now: by the object that has it, and in `_LISTS`."""
    loggers = [logging.root, *(one for one in _manager.loggerDict.values() if isinstance(one, logging.Logger))]
    now = {
        one: _copies({name: vars(one).get(name, value) for name, value in state.items()})
        for one, state in _SET_UP.items()
    }
    return now | {one: _state(one) for one in loggers}, [one[:] for one, _ in _LISTS]


def _keep_set_up(before, lists):
    """A library was loaded, and stays: so does what it set up meanwhile. `_look()` gave the rest before."""
    now, lists_now = _look()
    for one, begin in (_SET_UP | _KEPT_LOGGERS).items():
        if one in now:
            begin.update(_merged(begin, before.get(one) or _blank(one.name), now[one]))
    # `_place` fills it, for each program.
    _SET_UP[_manager]["loggerDict"] = {}
    for (_, begin), old, new in zip(_LISTS, lists, lists_now, strict=True):
        begin[:] = _merged_value(begin, old, new)


class _Asking(io.RawIOBase):
    """The standard input of a program that was given none: asks the reader for each line.

    Where nobody can be asked, or the program cannot be suspended, it is at its end."""

    def __init__(self, ask):
        self._ask = ask
        self._left = b""

    def readable(self):
        return True

    def readinto(self, buffer):
        if not self._left:
            self._left = self._line()
        part = self._left[: len(buffer)]
        buffer[: len(part)] = part
        self._left = self._left[len(part) :]
        return len(part)

    def _line(self):
        if _inside is None or self._ask is None or not can_run_sync():
            if _inside is not None:
                _inside.unasked = True
            return b""
        line = _inside.wait(self._ask)
        if line is None:
            # The reader has no more: a program that reads on is at the end, and asks nobody.
            self._line = lambda: b""
            return b""
        return f"{line}\n".encode("utf-8", "surrogatepass")


def _system(stdin="", ask=None, argv=()):
    """What a program finds in `sys`, and may replace: its streams and its arguments."""
    source = io.BytesIO(stdin.encode("utf-8", "surrogatepass")) if stdin else _Asking(ask)
    stdout = _output(1, "<stdout>", "strict")
    stderr = _output(2, "<stderr>", "backslashreplace")
    return {
        "stdin": io.TextIOWrapper(io.BufferedReader(source), "utf-8", "surrogatepass"),
        "stdout": stdout,
        "stderr": stderr,
        "__stdout__": stdout,
        "__stderr__": stderr,
        "displayhook": _show,
        "argv": ["main.py", *argv],
    }


class _RunToAwait(ast.NodeTransformer):
    """`asyncio.run(x)` outside any function or class becomes `await x`."""

    def visit_FunctionDef(self, node):
        return node

    visit_AsyncFunctionDef = visit_FunctionDef
    visit_ClassDef = visit_FunctionDef
    visit_Lambda = visit_FunctionDef

    def visit_Call(self, node):
        self.generic_visit(node)
        function = node.func
        if (
            isinstance(function, ast.Attribute)
            and function.attr == "run"
            and isinstance(function.value, ast.Name)
            and function.value.id == "asyncio"
            and len(node.args) == 1
            and not node.keywords
            and not isinstance(node.args[0], ast.Starred)
        ):
            return ast.copy_location(ast.Await(value=node.args[0]), node)
        return node


def _is_shown(statement, source):
    """Whether a notebook shows the value of a cell's last `statement`: no `;` follows it."""
    if not isinstance(statement, ast.Expr):
        return False
    line = _lines(source)[statement.end_lineno - 1].encode("utf-8", "surrogatepass")
    return not line[statement.end_col_offset :].lstrip().startswith(b";")


def _compile(source, filename, cell, change=None):
    """The code of a file: of a `cell` that ends with a value to show, in two parts.

    `change` is another `ast.NodeTransformer` to pass it through."""
    tree = ast.parse(source, filename, "exec")
    if change is not None:
        tree = change.visit(tree)
    tree = ast.fix_missing_locations(_RunToAwait().visit(tree))
    trees = [(tree, "exec")]
    if cell and tree.body and _is_shown(tree.body[-1], source):
        # The mode of Python's prompt, which gives the value to `sys.displayhook`.
        trees.append((ast.Interactive([tree.body.pop()]), "single"))
    return [compile(t, filename, mode, flags=_FLAGS, dont_inherit=True) for t, mode in trees]


def _range(line, start, end):
    return {
        "start": {"line": max(line - 1, 0), "character": max(start, 0)},
        "end": {"line": max(line - 1, 0), "character": max(end, 0)},
    }


def _diagnostic(error, name, source):
    """The diagnostic for `error` in the program, the file `name`, or None."""
    message = "".join(traceback.format_exception_only(type(error), error)).strip()
    message = message.splitlines()[-1] if message else type(error).__name__
    lines = _lines(source)
    if isinstance(error, SyntaxError) and error.filename == name and error.lineno:
        line = lines[error.lineno - 1].rstrip("\r\n") if error.lineno <= len(lines) else ""
        start = (error.offset or 1) - 1
        end = start + 1
        if error.end_lineno == error.lineno and error.end_offset:
            end = max(error.end_offset - 1, start + 1)
        return {
            "range": _range(
                error.lineno,
                _utf16(line, min(start, len(line))),
                _utf16(line, min(end, max(len(line), 1))),
            ),
            "severity": 1,
            "source": "python",
            "message": message,
        }
    frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == name]
    if not frames:
        return None
    frame = frames[-1]
    line = lines[frame.lineno - 1].rstrip("\r\n") if frame.lineno <= len(lines) else ""
    start = len(line) - len(line.lstrip())
    return {
        "range": _range(frame.lineno, _utf16(line, start), _utf16(line, len(line))),
        "severity": 1,
        "source": "python",
        "message": _beside(error, name) + message,
    }


def _beside(error, name):
    """`greet.py:2: ` for an error that came from a file beside the program, else nothing."""
    places = [(f.filename, f.lineno) for f in traceback.extract_tb(error.__traceback__)]
    if isinstance(error, SyntaxError):
        places.append((error.filename or "", error.lineno))
    home = f"{_HOME}/"
    own = [(file, line) for file, line in places if file == name or file.startswith(home)]
    file, line = own[-1] if own else ("", 0)
    return f"{file.removeprefix(home)}:{line}: " if file.startswith(home) else ""


def _places_of(module):
    """Where `module` came from: its file, and the directories of a package."""
    places = [getattr(module, "__file__", None), *(getattr(module, "__path__", None) or [])]
    # A program may give its module any value for a place.
    return [place for place in places if isinstance(place, str)]


def _own(module):
    """Whether `module` is the program's own: not the interpreter's, nor an installed package's."""
    spec = getattr(module, "__spec__", None)
    if spec is not None and spec.origin in ("built-in", "frozen"):
        return False
    if getattr(module, "__name__", None) == _TURTLE:
        return True
    return not any(place.startswith(_KEPT) for place in _places_of(module))


def _take(before, shadowed):
    """Removes the modules the program added from `sys.modules`, and gives them by name.

    A submodule goes with the module it is of. Where files of the program have `shadowed` modules of the
    standard library, those that it loaded are its own too: they may have imported these files."""

    def goes(module):
        return _own(module) or (shadowed and any(p.startswith(_LIBRARY) for p in _places_of(module)))

    own = {
        name: module
        for name, module in list(sys.modules.items())
        if name not in before and goes(sys.modules.get(name.partition(".")[0], module))
    }
    for name in own:
        del sys.modules[name]
    return own


def _pop(names):
    """Removes the modules `names`, with their submodules, from `sys.modules`, and gives them by name."""
    return {name: sys.modules.pop(name) for name in list(sys.modules) if name.partition(".")[0] in names}


class _Installed:
    """Finds what stays loaded after the program, before any other finder does: the installed packages and
    the extension modules of the standard library. Each is loaded apart from the program
    (`_Environment.apart`), so no file of the program is in what the next one finds."""

    def __init__(self, environment):
        self._environment = environment

    def find_spec(self, name, path=None, target=None):
        if name.partition(".")[0] in self._environment.shadowing():
            return None
        spec = importlib.machinery.PathFinder.find_spec(name, path, target)
        place = (spec and spec.has_location and spec.origin) or ""
        if not place.startswith(_KEPT) or place.startswith(_LIBRARY):
            return None
        spec.loader = _Apart(spec.loader, self._environment)
        return spec


class _Apart:
    """Loads a module with its own `loader`, apart from the program."""

    def __init__(self, loader, environment):
        self._loader = loader
        self._environment = environment

    def create_module(self, spec):
        with self._environment.apart():
            return self._loader.create_module(spec)

    def exec_module(self, module):
        module.__spec__.loader = module.__loader__ = self._loader
        with self._environment.apart():
            self._loader.exec_module(module)


# What backend.py hands a shown figure to.
_display = types.ModuleType("_paidia_display")
_display.show = lambda svg: _emit("image", svg)
_display.emit = _emit
sys.modules[_display.__name__] = _display


def install(backend, turn, there, libraries):
    """Makes `backend` (backend.py's text) matplotlib's backend, for a program that imports it.

    `turn(emit)` hears whose turn it is to compute: by the `emit` of its program, or None. `there` is the
    sentence that says what there is to import, and `libraries` (a JSON list) the names of what the site added."""
    global _turn, _there, _libraries
    _turn = turn
    _there, _libraries = there, json.loads(libraries)
    path = pathlib.Path(sysconfig.get_paths()["purelib"], "_paidia_matplotlib.py")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(backend, encoding="utf-8")
    os.environ["MPLBACKEND"] = "module://_paidia_matplotlib"


def _html(value):
    """The value as HTML, if it has the method that notebooks ask for it."""
    method = getattr(type(value), "_repr_html_", None)
    html = method(value) if callable(method) else None
    return html if isinstance(html, str) else None


def _show(value):
    """`sys.displayhook` of a cell. Python's own would also put the value into `builtins`."""
    figure = sys.modules.get("matplotlib.figure")
    if figure is not None and isinstance(value, figure.Figure):
        importlib.import_module("_paidia_matplotlib").display(value)
    elif (html := _html(value)) is not None:
        _emit("html", html)
    elif value is not None:
        print(repr(value))


# Every program runs in this directory. While another computes, its files wait in a place of their
# own under `_ASIDE`.
_HOME = os.getcwd()
_ASIDE = "/home/sessions"
_places = itertools.count()
_PATH = sys.path[:]
_MAIN = sys.modules["__main__"]


class _Environment:
    """What a program finds in the interpreter as it left it, and the runs of a session share."""

    def __init__(self, name="__main__"):
        self.main = types.ModuleType(name)
        self.main.__builtins__ = builtins
        # Where the program's text and figures go: None, nowhere, between two runs.
        self.emit = None
        self.runs = 0
        # What watches the program, for the output `steps` (steps.py).
        self.steps = None
        # The task that runs the program, None between two runs; and whether Stop ended it.
        self.task = None
        self.stopped = False
        # The tasks that the runs before this one left, which go on in a notebook.
        self.older = set()
        # The error of an exchange that failed, with which the program ends.
        self.broken = None
        # While the program waits for a line: the steps of its tasks that came due, which wait too.
        self.held = None
        # Whether the program read input that nobody gave.
        self.unasked = False
        # The code of each run, by the name of its file, for as long as something may call it, and
        # the lines of these files for a traceback.
        self.code = {}
        self.lines = {}
        # What is taken out of the interpreter while another program computes.
        self.modules = {}
        self.path = _PATH[:]
        self.directory = _HOME
        # Where its files wait: None while they are in `_HOME`, and before it has any.
        self.files = None
        # The files beside the code that it was given, by name, and those of them to write.
        self.given = {}
        self.changed = set()
        # The modules that these files take the place of while it computes.
        self.shadowed = {}
        self.installed = _Installed(self)
        self.system = _system()
        # The descriptors 1 and 2 that it changed (`_take_outputs`).
        self.outputs = {}
        self.matplotlib = None
        self.films = None
        # What it set up in `logging`, `warnings` and `gc` (`_take_set_up`).
        self.set_up = None
        # What runs at its end: its `atexit` handlers, and what it made of `_library()`, beside what
        # was there when it was put in.
        self.exits = []
        self.mine = {}
        self.others = {}
        # Whether a module is loaded that stays after the program: what it registers meanwhile is not the
        # program's. What it registers later, in a call of the program's, is.
        self.loading = False
        # What the collector made anew as it freed what this one had left (`_free`).
        self.again = []
        self.closed = False

    def enter(self):
        """Puts the environment into the interpreter."""
        # A file that an ended program made of a descriptor closes it when it is freed.
        _drop_outputs(_take_outputs())
        outputs, self.outputs = self.outputs, {}
        _put_outputs(outputs)
        names = self.shadowing()
        self.shadowed = _pop(names)
        if names:
            sys.meta_path.insert(0, self.installed)
        self.before = set(sys.modules)
        sys.modules.update(self.modules)
        sys.modules[self.main.__name__] = self.main
        linecache.cache.update(self.lines)
        sys.path = self.path
        # The import system may know the directory, and those in it, with another program's files.
        for place in [p for p in sys.path_importer_cache if f"{p}/".startswith(f"{_HOME}/")]:
            del sys.path_importer_cache[place]
        for name, value in self.system.items():
            setattr(sys, name, value)
        if self.set_up is not None:
            _put_set_up(*self.set_up)
        _forget_shown()
        if self.matplotlib is not None:
            settings, figures = self.matplotlib
            sys.modules["matplotlib"].rcParams.update(settings)
            sys.modules["matplotlib._pylab_helpers"].Gcf.figs.update(figures)
        if self.films is not None:
            sys.modules[_FILMS].put(*self.films)
        os.chdir("/")
        try:
            os.rmdir(_HOME)
        except OSError:
            # What was written while no program computed is nobody's.
            _remove(_aside())
        files, self.files = self.files, None
        if files is None:
            os.mkdir(_HOME)
        else:
            os.rename(files, _HOME)
        os.chdir(_HOME)
        self.write()
        with contextlib.suppress(OSError):
            os.chdir(self.directory)
        self.others = _library()

    def leave(self):
        """Takes the environment out of the interpreter: another program computes next."""
        self.claim()
        self.outputs = _take_outputs()
        sys.meta_path[:] = [finder for finder in sys.meta_path if finder is not self.installed]
        self.modules = _take(self.before, not self.shadowing().isdisjoint(sys.stdlib_module_names))
        sys.modules.update(self.shadowed)
        sys.modules["__main__"] = _MAIN
        for name in self.lines:
            linecache.cache.pop(name, None)
        self.path = sys.path
        sys.path = _PATH[:]
        for name, value in _system().items():
            self.system[name] = getattr(sys, name, None)
            setattr(sys, name, value)
        self.set_up = _take_set_up()
        if "matplotlib.pyplot" in sys.modules:
            matplotlib = sys.modules["matplotlib"]
            figures = sys.modules["matplotlib._pylab_helpers"].Gcf.figs
            self.matplotlib = matplotlib.rcParams.copy(), figures.copy()
            figures.clear()
            matplotlib.rc_file_defaults()
        if _FILMS in sys.modules:
            self.films = sys.modules[_FILMS].take()
        with contextlib.suppress(OSError):
            self.directory = os.getcwd()
        os.chdir("/")
        self.files = _aside()
        if self.closed:
            # What the tasks of a closed one still write is for nobody.
            _remove(self.files)
            self.files = None
            self.drop()
        os.mkdir(_HOME)
        os.chdir(_HOME)

    def drop(self):
        """Forgets what the program did to the descriptors 1 and 2."""
        outputs, self.outputs = self.outputs, {}
        _drop_outputs(outputs)

    def fail(self, error):
        """The environment could not be put in or taken out: its program ends, with the error."""
        self.broken = self.broken or error
        for task in self.tasks() | {self.task}:
            # The one that computes hears of it from `_resume`.
            if task not in (None, asyncio.current_task()):
                _cancel(task)

    def give(self, files):
        """The files beside the code as they are now, for the next `enter`.

        In a session one that did not change stays as the program left it, and with one that did
        the modules of the directory are imported again."""
        self.changed |= {n for n in files.keys() | self.given.keys() if files.get(n) != self.given.get(n)}
        self.given = files
        if self.changed:
            self.modules = {
                name: module
                for name, module in self.modules.items()
                if not any(place.startswith(f"{_HOME}/") for place in _places_of(module))
            }

    def shadowing(self):
        """The modules that the files beside the code are, but for those that Python loads first."""
        names = {name.removesuffix("/__init__.py").removesuffix(".py") for name in self.given if name.endswith(".py")}
        # A directory without `__init__.py` takes no other module's place.
        return {name for name in names if "/" not in name} - _FIRST

    @contextlib.contextmanager
    def apart(self):
        """Puts Python's own modules in the place of the program's, and hides its files.

        What is loaded meanwhile stays, but where the program has a module of that name."""
        self.claim()
        own = _take(self.before, True)
        sys.modules.update(self.shadowed)
        # `logging` may be another one here than the program's.
        self.others = _library()
        path, sys.path = sys.path, [place for place in _PATH if place]
        finders, sys.meta_path = sys.meta_path, [f for f in sys.meta_path if f is not self.installed]
        try:
            yield
        finally:
            sys.meta_path, sys.path = finders, path
            self.shadowed = _pop(self.shadowing() | {name.partition(".")[0] for name in own})
            self.before = set(sys.modules)
            sys.modules.update(own)
            self.others = _library()

    @contextlib.contextmanager
    def loads(self, stays):
        """While a module is loaded, which `stays` after the program or does not."""
        self.claim()
        loading, self.loading = self.loading, stays
        # What a library loads in its turn is seen with it.
        before = _look() if stays and not loading else None
        try:
            yield
        finally:
            self.claim()
            self.loading = loading
            if before is not None:
                _keep_set_up(*before)

    def write(self):
        """Writes the files that changed into the directory, and removes those that are gone."""
        for name in self.changed:
            path = pathlib.Path(_HOME, name)
            if name in self.given:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(self.given[name].encode("utf-8", "surrogatepass"))
            else:
                path.unlink(missing_ok=True)
            # Python takes a file of the same second and size for the one it compiled.
            shutil.rmtree(path.parent / "__pycache__", ignore_errors=True)
        self.changed = set()

    def begin(self, emit, system):
        """A run begins, whose output `emit` gets."""
        self.emit = emit
        self.system = system
        self.runs += 1
        self.task = asyncio.current_task()
        self.older = self.tasks()
        self.stopped = self.unasked = False
        self.broken = None

    def claim(self):
        """What came to `_library()` since the last look is the program's, but for that of a module that stays."""
        now = _library()
        if not self.loading:
            self.mine |= {key: one for key, one in now.items() if key not in self.others}
        self.others = now

    def finish(self):
        """The program has ended by itself: does what Python does then, until a Stop.

        Its `atexit` handlers run, the last one first, then the finalizers and the log handlers that it
        made. Then all is freed that its names hold: a stream that it left open writes what it has."""
        while self.exits and not self.stopped:
            self.attempt(*self.exits.pop())
        self.claim()
        mine = [*self.mine.values()]
        self.mine = {}
        finalizers = [one for one in mine if isinstance(one, weakref.finalize)]
        for finalizer in reversed(finalizers):
            if finalizer.atexit and not self.stopped:
                self.attempt(finalizer, (), {})
        # One that is not to run at the end does not run as its object is freed either.
        for finalizer in finalizers:
            finalizer.detach()
        if handlers := [one for one in mine if isinstance(one, weakref.ref)]:
            self.attempt(sys.modules["logging"].shutdown, (handlers,), {})
        if self.stopped:
            return
        # What others left to be freed goes first, or it would print among this program's things.
        if _computed != {self}:
            _free()
            _exchange(self)
            _computed.add(self)
        _take(self.before, False)
        self.main = types.ModuleType(self.main.__name__)
        sys.modules[self.main.__name__] = self.main
        # What the collector begins, such as the end of an unfinished asynchronous generator, is
        # nobody's: the event loop has no more turn for this program.
        _for_nobody.copy().run(gc.collect)

    def attempt(self, function, arguments, named):
        """Calls a handler. Its error is told, and changes nothing of how the program ended."""
        try:
            function(*arguments, **named)
        except BaseException as error:
            if self.stopped:
                return
            lines = traceback.format_exception(type(error), error, error.__traceback__.tb_next)
            _tell(self, f"Exception ignored in atexit callback {_name(function)}:\n{''.join(lines)}")

    def end(self):
        """The run is over. What it leaves is for the next one of its session."""
        # Also what its tasks printed as they were cancelled.
        with contextlib.suppress(BaseException):
            _flush()
        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is not None:
            pyplot.close("all")
        for name in [n for n, codes in self.code.items() if not any(code() for code in codes)]:
            del self.code[name], self.lines[name]
            linecache.cache.pop(name, None)
        # What it leaves is freed once it is out: nothing of that is shown.
        _exchange(None)
        self.drop()
        self.emit = None
        self.older = set()
        self.system = _system()

    def wait(self, ask):
        """What `ask()` promises. The program does nothing until then, as at a terminal; others do."""
        self.held = []
        try:
            return _suspend(ask(), line=True)
        except JsException:
            if self.stopped:
                raise asyncio.CancelledError from None
            raise
        finally:
            held, self.held = self.held, None
            for step in held:
                _loop_call_later(0, step.turn)

    def compile(self, source, name, cell, change=None):
        """The code of a file. A traceback finds the file's lines as long as some of it lives."""
        self.lines[name] = linecache.cache[name] = (len(source), None, _lines(source), name)
        self.code[name] = []
        codes = _compile(source, name, cell, change)
        nested = codes[:]
        while nested:
            code = nested.pop()
            self.code[name].append(weakref.ref(code))
            nested += [c for c in code.co_consts if isinstance(c, types.CodeType)]
        return codes

    def tasks(self):
        """The tasks the program began that are not over, but for the one that runs it."""
        return {
            task
            for task in asyncio.all_tasks(_loop)
            if task is not self.task and task.get_context().get(_environment) is self
        }

    def close(self):
        """Ends the program's tasks, and removes its files."""
        self.closed = True
        if _inside is self:
            _switch(None)
        for task in self.tasks():
            _cancel(task)
        _remove(self.files)
        self.files = None
        self.drop()


def _aside():
    """Moves what is at `_HOME` to a place of its own, and gives the place: None if nothing is there.

    The place is new each time, so what stays in one is in the way of no program."""
    if not os.path.lexists(_HOME):
        return None
    os.makedirs(_ASIDE, exist_ok=True)
    place = f"{_ASIDE}/{next(_places)}"
    os.rename(_HOME, place)
    return place


def _remove(place):
    """Removes what a program left at `place`, a place of `_aside`, whatever it made of it."""
    with contextlib.suppress(OSError):
        if place is None:
            return
        if os.path.islink(place) or not os.path.isdir(place):
            os.unlink(place)
            return
        try:
            shutil.rmtree(place)
        except OSError:
            # A directory that lacks a permission can be neither read nor emptied.
            directories = [place]
            while directories:
                directory = directories.pop()
                os.chmod(directory, 0o700)
                with os.scandir(directory) as entries:
                    directories += [e.path for e in entries if e.is_dir(follow_symlinks=False)]
            shutil.rmtree(place)


def _switch(environment):
    """Puts an environment into the interpreter, or none, in the place of the one that is there.

    What the program that computed can no longer reach is freed first, while it is still in: a `__del__`
    prints in the output of its own program, and the collector finds nothing of it in another's turn.
    Between two programs that only happens as often as `_is_due` says."""
    if environment is _inside:
        return
    if _computed and (environment is None or environment is _nobody or _is_due()):
        _free()
    _exchange(environment)
    if environment not in (None, _nobody):
        environment.again.clear()


def _is_due():
    """Whether the collector may run as one program's turn follows another's.

    It looks through all that the programs hold. Where that takes long, it gets a tenth of the time."""
    return _cost < _SHORT or _clock() - _freed > 9 * _cost


def _free():
    """Runs the collector for the program that is in, if no other computed since it last ran.

    Else it runs for nobody, with none in: whose the things are that it frees cannot be told."""
    global _cost, _freed
    environment = _inside or _nobody
    if _computed != {environment}:
        environment = _nobody
        if _inside is not None:
            _exchange(None)
    _computed.clear()
    context = contextvars.Context()
    context.run(_environment.set, environment)
    began = _clock()
    context.run(gc.collect)
    _freed = _clock()
    _cost = _freed - began
    # A `__del__` may make another object with one, which would be freed in the turn of whoever comes next.
    # It is held until its program computes again: for ever, if that has ended.
    environment.again += [one for one in gc.get_objects(generation=0) if _is_ended_by_python(one)]


def _is_ended_by_python(one):
    """Whether an object has a `__del__` that is written in Python."""
    return isinstance(getattr(type(one), "__del__", None), types.FunctionType)


def _exchange(environment):
    """Takes out the environment that is in the interpreter, and puts in another or none.

    One that cannot be moved fails its own program. What another left in its directory fails none:
    each has a place of its own (`_aside`)."""
    global _inside
    left, _inside = _inside, environment
    for one, move in (left, _Environment.leave), (environment, _Environment.enter):
        if one is not None:
            try:
                move(one)
            except Exception as error:
                one.fail(error)
    _turn(None if environment is None else environment.emit)


def _resume(environment):
    """Puts in the environment of the program that computes."""
    _switch(environment)
    _computed.add(environment or _nobody)
    if environment is not None and environment.broken is not None:
        raise environment.broken


class _Step(asyncio.Handle):
    """A callback of the event loop, which runs in the environment of the program it belongs to."""

    def turn(self):
        """Runs it, unless it was cancelled. While its program waits for a line, it waits too."""
        if self.cancelled():
            return
        environment = self.get_context().get(_environment)
        if environment is not None:
            if environment.held is not None:
                environment.held.append(self)
                return
            _switch(environment)
        _computed.add(_inside or _nobody)
        self._run()


def _call_later(delay, callback, *arguments, context=None):
    """The event loop's `call_later`, through which every step of a task goes."""
    step = _Step(callback, arguments, _loop, context)
    _loop_call_later(delay, step.turn)
    return step


def _until(future):
    """Suspends the program until `future` is over, and gives what it gave: its error is raised here.

    Not by `run_sync(future)`: Pyodide prints the error of a future that it waits for so, also one
    that the program handles or that Stop causes, and among the things of the program that
    computes then."""
    over = asyncio.Future(loop=_loop)
    # In a context of its own: the callback is no step of the program, which may be held.
    future.add_done_callback(lambda _: over.set_result(None), context=contextvars.Context())
    run_sync(over)
    return future.result()


def _suspend(awaitable, line=False):
    """What `awaitable` gives, for programs and for Pyodide itself, which know this as `run_sync`.

    The program is suspended in the middle of a step until then. `line` says that it is the future
    of a line: the program's tasks are held while it waits (`_Environment.wait`), and it is not."""
    if not can_run_sync():
        # It raises the error that says so.
        return run_sync(awaitable)
    environment, task = _inside, asyncio.current_task()
    _suspended[task] = future = awaitable if line else asyncio.ensure_future(awaitable)
    try:
        return _until(future)
    finally:
        try:
            # Its program waits for a line by now: so does this, for a step, which is held until then.
            while not line and environment is not None and environment.held is not None:
                _suspended[task] = step = asyncio.ensure_future(asyncio.sleep(0))
                _until(step)
        finally:
            _suspended.pop(task, None)
            _resume(environment)


def _cancel(task):
    """Cancels a task where it waits: also in the middle of a step, for another task."""
    # As often as there are any: two may wait for each other.
    for _ in range(len(_suspended)):
        task = _suspended.get(task, task)
    if isinstance(task, asyncio.Future):
        task.cancel()


_loop = asyncio.get_event_loop()
_loop_call_later, _loop.call_later = _loop.call_later, _call_later
# `sys.exit()` in a task leaves the task's step too. The program hears of it where it awaits the
# task; without these the event loop hands it to JavaScript, where Pyodide ends the interpreter.
_loop._system_exit_handler = lambda _: None
_loop._keyboard_interrupt_handler = lambda: None
for _module in _pyodide_core, pyodide.ffi, pyodide.webloop:
    _module.run_sync = _suspend
for _name, _value in _system().items():
    setattr(sys, _name, _value)
# The environments of the sessions, by name.
_sessions = {}
# What the tasks wait for that are suspended in the middle of a step.
_suspended = {}
# The environment that is in the interpreter: that of the program that computes, or computed last.
_inside = None
_turn = None
_there, _libraries = "", []
# The environments of the programs that computed since the collector last ran.
_computed = set()
# How long it took then, and when that was, in seconds. One that takes less than `_SHORT` always runs.
_cost = _freed = 0
_SHORT = 0.002
_clock = time.perf_counter
# The environment of the program that began the task which computes.
_environment = contextvars.ContextVar("environment", default=None)
# The environment of no program: what the collector runs for one that has ended computes in it, and
# so does what that begins, as the `finally` of an unfinished asynchronous generator does. What it
# prints and writes is for nobody.
_nobody = _Environment()
_nobody.closed = True
_for_nobody = contextvars.Context()
_for_nobody.run(_environment.set, _nobody)


def forget(session=None):
    """Forgets a session, or every one. One whose run is under way is closed at its end."""
    # What is freed here may close the descriptors 1 and 2: no program is in then.
    _switch(None)
    # What it held is nobody's: the collector frees that with none in (`_free`).
    _computed.add(_nobody)
    for name in list(_sessions) if session is None else [session]:
        environment = _sessions.pop(name, None)
        if environment is not None and environment.task is None:
            environment.close()


def run(*given):
    """The task that runs a program."""
    task = _loop.create_task(_run(*given))
    task.add_done_callback(_collect, context=_for_nobody)
    return task


def _collect(_):
    """The first step after a program's last: what the program left was freed before it (`_switch`).

    A function holds the module that holds it, so only the collector does that, and by itself it looks
    for it during a long run alone."""
    # What the programs before left behind had until now to end.
    for task in _nobody.tasks():
        _cancel(task)
    _computed.clear()
    if not _sessions and not asyncio.all_tasks(_loop):
        _keep()


def _keep():
    """The collector passes over what the interpreter holds now, where that has a module more.

    Called while there is no program: a library that one loaded stays, and to look through it at each
    exchange (`_switch`) takes a millisecond for numpy."""
    global _kept
    if len(sys.modules) > _kept:
        _kept = len(sys.modules)
        gc.freeze()


def stop(task):
    """Ends the program that `task` runs where it waits, as Ctrl-C ends `asyncio.run`."""
    environment = task.get_context().get(_environment)
    if environment is None:
        # It has none after its last step, and none before its first. Stop waits for the first: a
        # task that is cancelled before it begins ends with that error, which Pyodide prints.
        if not task.done():
            _loop.call_soon(stop, task)
        return
    environment.stopped = True
    # A task of the run that is suspended in the middle of a step does not hear of Stop from the
    # one that awaits it.
    for one in {task} | (environment.tasks() - environment.older) & _suspended.keys():
        _cancel(one)


# What a reader is told whose program failed after it read input that nobody gave.
_NO_INPUT = (
    "The program reads input, and there was none: "
    "if the page has a field for it, type it there before Run.\n"
)


def _lacks(error):
    """What a reader is told of an error that comes of what there is not here, besides the traceback."""
    if isinstance(error, ModuleNotFoundError) and error.name and "." not in error.name:
        # One that is in the package did not arrive, or the program names it in no `import`.
        if error.name in (_TURTLE, *_libraries):
            return ""
        if error.name in sys.stdlib_module_names:
            return f"Python has no {error.name} in a browser.\n"
        return f"{_there}\n"
    # What Pyodide's sockets say of every host; `URLError` has it in its text alone.
    if isinstance(error, OSError) and os.strerror(errno.EHOSTUNREACH) in str(error):
        return "A program here has no network.\n"
    return ""


def _loads(load):
    """A loader's method `load`, of a spec or a module, that tells the program what it loads
    (`_Environment.loads`)."""

    def loading(self, one):
        if _inside is None:
            return load(self, one)
        spec = getattr(one, "__spec__", one)
        stays = (getattr(spec, "origin", None) or "").startswith(_KEPT) and spec.name != _TURTLE
        with _inside.loads(stays):
            return load(self, one)

    # Python leaves the import system's own frames out of a traceback, by the name of their file.
    loading.__code__ = loading.__code__.replace(co_filename=load.__code__.co_filename)
    return loading


_Extension = importlib.machinery.ExtensionFileLoader
# The class whose method loads what is written in Python, from a directory or an archive.
_Python = next(one for one in importlib.machinery.SourceFileLoader.__mro__ if "exec_module" in vars(one))
_Python.exec_module = _loads(_Python.exec_module)
_Extension.create_module = _loads(_Extension.create_module)
_Extension.exec_module = _loads(_Extension.exec_module)


def _exits():
    """The `atexit` handlers of the program that computes."""
    return [] if _inside is None else _inside.exits


def _register(function, /, *arguments, **named):
    """`atexit.register` of a program."""
    if _inside is None or _inside.loading:
        return _atexit_register(function, *arguments, **named)
    if not callable(function):
        raise TypeError("the first argument must be callable")
    _inside.exits.append((function, arguments, named))
    return function


def _unregister(function, /):
    """`atexit.unregister` of a program."""
    exits = _exits()
    exits[:] = [one for one in exits if one[0] != function]


def _run_exits():
    """`atexit._run_exitfuncs` of a program."""
    while exits := _exits():
        _inside.attempt(*exits.pop())


def _name(function):
    """`repr` of a handler, and never an exception."""
    try:
        return repr(function)
    except Exception:
        return object.__repr__(function)


# All programs share the interpreter, whose own handlers are in the one list of `atexit`: they are not to
# run at a program's end.
_atexit_register = atexit.register
atexit.register, atexit.unregister, atexit._run_exitfuncs = _register, _unregister, _run_exits
atexit._clear, atexit._ncallbacks = lambda: _exits().clear(), lambda: len(_exits())
# It would register once, in the list of one program: `finish` runs the finalizers.
weakref.finalize._registered_with_atexit = True


def _films(environment):
    """The module that shows the scenes of a program, or None where ManimGX is not installed."""
    if _FILMS not in sys.modules:
        if not os.path.exists(_FILMS_FILE):
            return None
        with environment.apart():
            importlib.import_module(_FILMS)
    return sys.modules[_FILMS]


def _tell(environment, text):
    """Writes what Python says of a program's end to its `sys.stderr`, or past one that takes no text."""
    try:
        sys.stderr.write(text)
        sys.stderr.flush()
    except BaseException:
        environment.emit("stderr", text)


async def _run(source, emit, stdin, ask, argv, files, session, tests=None, report=None, page=None):
    cell = session is not None
    # Whatever it costs, and also where none is in, as after `forget`: nothing that was left before is
    # freed among this program's things.
    _free()
    # The program that computed last may still be in, and one that has ended may have closed 1 or 2.
    _switch(None)
    _drop_outputs(_take_outputs())
    environment = _sessions.get(session) or _Environment("__main__" if tests is None else "main")
    if cell:
        _sessions[session] = environment
    _environment.set(environment)
    environment.begin(emit, _system(stdin, ask, json.loads(argv)))
    # A cell has a file name of its own, as at Python's prompt: later ones may call its functions.
    main = f"<run {environment.runs}>" if cell else "main.py"
    environment.give(dict(json.loads(files)))
    try:
        _resume(environment)
        codes = environment.compile(source, main, cell)
        films = _films(environment)
        if page is not None:
            environment.steps = _Steps(source, main, page)
            for code in codes:
                environment.steps.watch(code)
        for code in codes:
            result = eval(code, environment.main.__dict__)
            if code.co_flags & inspect.CO_COROUTINE:
                await result
        pyplot = sys.modules.get("matplotlib.pyplot") if cell else None
        if pyplot is not None:
            pyplot.show()
        if films is not None and tests is None:
            await films.show(environment.main, cell)
        if tests is not None:
            return json.dumps(await _check(tests, environment, source, report))
        _flush()
        return None
    except BaseException as error:
        if environment.stopped:
            return None
        error = environment.broken or error
        # What it printed comes before what is said of its end.
        with contextlib.suppress(BaseException):
            _flush()
        if page is not None:
            page.end()
        # A program that ends itself has ended well, but before its tests.
        if isinstance(error, SystemExit) and tests is None:
            if error.code is None or isinstance(error.code, int):
                # A system keeps the last byte.
                status = (error.code or 0) & 0xFF
                return json.dumps({"diagnostics": [], "exit": status}) if status else None
            _tell(environment, f"{error.code}\n")
            return json.dumps({"diagnostics": []})
        tb = error.__traceback__
        # Frames of this file and of the parser come before the program's own.
        while tb is not None and tb.tb_frame.f_code.co_filename != main:
            tb = tb.tb_next
        _tell(environment, "".join(traceback.format_exception(type(error), error, tb)))
        # It holds the program's names, which `finish` frees.
        tb = None
        if environment.unasked:
            _tell(environment, _NO_INPUT)
        # An error of the program's own may have a name or a text that raises another.
        with contextlib.suppress(BaseException):
            _tell(environment, _lacks(error))
        diagnostic = _diagnostic(error, main, source)
        return json.dumps({"diagnostics": [diagnostic] if diagnostic else []})
    finally:
        # What a turtle drew is there to see, also when the program failed. A program may have a `turtle` of its own.
        show = getattr(sys.modules.get(_TURTLE), "_show", None)
        if show is not None and tests is None and not environment.stopped and environment.broken is None:
            try:
                show()
            except Exception:
                _tell(environment, traceback.format_exc())
        # As `asyncio.run` does, a program ends its tasks with it. In a notebook they go on, but
        # for those of a cell that was stopped.
        left = environment.tasks()
        if cell:
            left = left - environment.older if environment.stopped else set()
        for task in left:
            _cancel(task)
        # A task that ends cancelled has its error printed by Pyodide, for the page that awaits it.
        with contextlib.suppress(asyncio.CancelledError):
            if left:
                await asyncio.gather(*left, return_exceptions=True)
        # Nothing of a check's output is shown.
        if not cell and tests is None and not environment.stopped and environment.broken is None:
            environment.finish()
        environment.end()
        if _sessions.get(session) is not environment:
            environment.close()
        environment.task = None
        # What the event loop still does for this task is no step of the program.
        _environment.set(None)


# How many modules the interpreter had when `_keep` last did something.
_kept = 0
_keep()
