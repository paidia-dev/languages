"""Runs a program for the Python package's run worker (run.ts), inside Pyodide.

`run(parts, emit, stdin, argv, session, tests, report)` executes each (file name, source) of `parts` (a JSON
text) in order in one module, `__main__`. `emit(stream, text)` receives everything the
program writes to stdout and stderr, as it is written. `stdin` is the text `sys.stdin` reads
(`input()` too) and `argv` (a JSON list) the arguments after `main.py` in `sys.argv`. The answer is None when
the program ended normally, else a JSON text: {"diagnostics": [...]}, where a
diagnostic is the LSP's, at the line the exception came from. One runs at a time; `stop()` ends it.

Without a `session` a program finds nothing of the ones before it: not their names, their modules,
their tasks or the files in its directory. The runs of a session are the cells of a notebook
(docs/plan.md L66): each goes on with what the ones before it left (`_Environment`), until
`forget(session)`, and shows the value of its last expression.

With `tests`, the text of the page's tests, the program is loaded as a module that tests import: it
is `main`, not `__main__`. Its tests run after it (checks.py), and `report` hears of each.

Top-level `await` works. A top-level `asyncio.run(x)` runs as `await x`: the
program is already inside Pyodide's event loop, which `asyncio.run` refuses.

`emit("image", svg)` receives a figure the program shows (`plt.show()`, backend.py), which
`install(backend)` makes matplotlib's backend before the first run. `emit("html", text)` receives a
cell's value that has HTML of its own (`_repr_html_`, as a table of pandas has).
"""

import ast
import asyncio
import builtins
import contextlib
import contextvars
import gc
import importlib
import inspect
import io
import json
import linecache
import os
import pathlib
import re
import shutil
import sys
import sysconfig
import traceback
import types
import weakref

_FLAGS = ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
# Modules from the interpreter's own search path stay loaded between runs: the standard library
# (python314.zip, lib-dynload) and the installed packages. An extension module cannot be loaded
# twice, and a module that stays keeps the modules it imported. (sysconfig's paths are no test:
# Pyodide's begin with `//`, which no module's file does.)
_KEPT = tuple(f"{path}/" for path in sys.path if path)
# Python and the protocol end a line at \n, \r\n or \r, unlike `str.splitlines`.
_LINE_END = re.compile(r"(?<=\n)|(?<=\r)(?!\n)")


def _lines(source):
    """The lines of `source` with their line ends."""
    return [line for line in _LINE_END.split(source) if line]


def _utf16(line, column):
    """The UTF-16 length of the first `column` characters of `line`: the protocol's column."""
    return len(line[:column].encode("utf-16-le", "surrogatepass")) // 2


class _Stream(io.TextIOBase):
    """`sys.stdout` or `sys.stderr`: hands every write, unbuffered, to the program that writes."""

    def __init__(self, name):
        self._name = name

    @property
    def encoding(self):
        return "utf-8"

    @property
    def errors(self):
        return "strict"

    def writable(self):
        return True

    def isatty(self):
        return False

    def write(self, text):
        if not isinstance(text, str):
            raise TypeError(f"write() argument must be str, not {type(text).__name__}")
        # A session's task goes on when the run that began it is over, also beside another's.
        environment = _environment.get() or _current
        if text and environment is not None:
            environment.emit(self._name, text)
        return len(text)

    def flush(self):
        pass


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


def _diagnostic(error, sources):
    """The diagnostic for `error` in one of the program's own files, or None."""
    message = "".join(traceback.format_exception_only(type(error), error)).strip()
    message = message.splitlines()[-1] if message else type(error).__name__
    if isinstance(error, SyntaxError) and error.filename in sources and error.lineno:
        lines = _lines(sources[error.filename])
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
    frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename in sources]
    if not frames:
        return None
    frame = frames[-1]
    lines = _lines(sources[frame.filename])
    line = lines[frame.lineno - 1].rstrip("\r\n") if frame.lineno <= len(lines) else ""
    start = len(line) - len(line.lstrip())
    return {
        "range": _range(frame.lineno, _utf16(line, start), _utf16(line, len(line))),
        "severity": 1,
        "source": "python",
        "message": message,
    }


def _own(module):
    """Whether `module` is the program's own: not the interpreter's, nor an installed package's."""
    spec = getattr(module, "__spec__", None)
    if spec is not None and spec.origin in ("built-in", "frozen"):
        return False
    places = [getattr(module, "__file__", None), *(getattr(module, "__path__", None) or [])]
    return not any(place and place.startswith(_KEPT) for place in places)


def _take(before):
    """Removes the modules the program added from `sys.modules`, and gives them by name.

    A submodule goes with the module it is of."""
    own = {
        name: module
        for name, module in list(sys.modules.items())
        if name not in before and _own(sys.modules.get(name.partition(".")[0], module))
    }
    for name in own:
        del sys.modules[name]
    return own


def _nowhere(*_):
    pass


# What backend.py hands a shown figure to: the running program's output, else nothing.
_display = types.ModuleType("_paidia_display")
_display.show = _nowhere
sys.modules[_display.__name__] = _display


def install(backend):
    """Makes `backend` (backend.py's text) matplotlib's backend, for a program that imports it."""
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
        _current.emit("html", html)
    elif value is not None:
        print(repr(value))


# Every program runs in this directory. A session's files wait elsewhere between its runs.
_HOME = os.getcwd()
_ASIDE = "/home/sessions"
_PATH = sys.path[:]
_MAIN = sys.modules["__main__"]


class _Environment:
    """What the runs of a session share. A program without a session has one to itself."""

    def __init__(self, name="__main__"):
        self.main = types.ModuleType(name)
        self.main.__builtins__ = builtins
        # Where the running program's text and figures go: nowhere between two runs.
        self.emit = _nowhere
        self.runs = 0
        # The code of each run, by the name of its file, for as long as something may call it.
        self.code = {}
        # What is taken out of the interpreter between two runs.
        self.modules = {}
        self.path = _PATH
        self.directory = _HOME
        self.files = f"{_ASIDE}/{id(self)}"
        self.matplotlib = None

    def enter(self, emit):
        """Puts the environment into the interpreter, for a run whose output `emit` gets."""
        self.emit = emit
        self.runs += 1
        self.before = set(sys.modules)
        sys.modules.update(self.modules)
        sys.modules[self.main.__name__] = self.main
        if os.path.isdir(self.files):
            os.chdir("/")
            os.rmdir(_HOME)
            os.rename(self.files, _HOME)
        sys.path[:] = self.path
        # The import system may know the directory with another program's files.
        sys.path_importer_cache.pop(_HOME, None)
        with contextlib.suppress(OSError):
            os.chdir(self.directory)
        if self.matplotlib is not None:
            sys.modules["matplotlib"].rcParams.update(self.matplotlib)

    def leave(self):
        """Takes the environment out of the interpreter: the next run may be another program's."""
        self.emit = _nowhere
        self.modules = _take(self.before)
        sys.modules["__main__"] = _MAIN
        self.path = sys.path[:]
        sys.path[:] = _PATH
        with contextlib.suppress(OSError):
            self.directory = os.getcwd()
        os.chdir("/")
        os.makedirs(_ASIDE, exist_ok=True)
        if os.path.isdir(_HOME):
            os.rename(_HOME, self.files)
        os.mkdir(_HOME)
        os.chdir(_HOME)
        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is not None:
            pyplot.close("all")
            matplotlib = sys.modules["matplotlib"]
            self.matplotlib = matplotlib.rcParams.copy()
            matplotlib.rc_file_defaults()
        for name in [n for n, codes in self.code.items() if not any(code() for code in codes)]:
            del self.code[name]
            linecache.cache.pop(name, None)

    def compile(self, source, name, cell, change=None):
        """The code of a file. A traceback finds the file's lines as long as some of it lives."""
        linecache.cache[name] = (len(source), None, _lines(source), name)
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
            if task is not _task and task.get_context().get(_environment) is self
        }

    def close(self):
        """Ends the program's tasks, and removes its files and the lines of its code."""
        for task in self.tasks():
            task.cancel()
        shutil.rmtree(self.files, ignore_errors=True)
        for name in self.code:
            linecache.cache.pop(name, None)


def _reset_streams(stdin=""):
    """The streams of a run, and of what goes on after it."""
    sys.stdout, sys.stderr, sys.stdin = _stdout, _stderr, io.StringIO(stdin)
    sys.displayhook = _show


_loop = asyncio.get_event_loop()
_stdout, _stderr = _Stream("stdout"), _Stream("stderr")
_reset_streams()
# The environments of the sessions, by name.
_sessions = {}
# The environment of the program that runs, and the task that runs it.
_current = None
_task = None
# The environment of the program that began the task which computes.
_environment = contextvars.ContextVar("environment", default=None)


def forget(session=None):
    """Forgets a session, or every one. One whose run is under way is closed at its end."""
    for name in list(_sessions) if session is None else [session]:
        environment = _sessions.pop(name, None)
        if environment is not None and environment is not _current:
            environment.close()


def run(*given):
    """The task that runs a program."""
    global _task
    _task = _loop.create_task(_run(*given))
    # A function holds the module that holds it, so only the collector frees what a program left,
    # and by itself it looks for that during a long run alone.
    _task.add_done_callback(lambda _: gc.collect())
    return _task


def stop():
    """Ends the program that runs where it waits, as Ctrl-C ends `asyncio.run`."""
    _task.cancel()


async def _run(parts, emit, stdin, argv, session, tests=None, report=None):
    global _current
    cell = session is not None
    environment = _sessions.get(session) or _Environment("__main__" if tests is None else "main")
    if cell:
        _sessions[session] = environment
    _current = environment
    _environment.set(environment)
    environment.enter(emit)
    _reset_streams(stdin)
    sys.argv = ["main.py", *json.loads(argv)]
    _display.show = lambda svg: emit("image", svg)
    older = environment.tasks()
    # A cell has a file name of its own, as at Python's prompt: later ones may call its functions.
    main = f"<run {environment.runs}>" if cell else "main.py"
    files = [
        (main if name == "main.py" else f"{main} {name}" if cell else name, source)
        for name, source in json.loads(parts)
    ]
    sources = dict(files)
    try:
        for name, source in files:
            for code in environment.compile(source, name, cell and name == main):
                result = eval(code, environment.main.__dict__)
                if code.co_flags & inspect.CO_COROUTINE:
                    await result
        pyplot = sys.modules.get("matplotlib.pyplot") if cell else None
        if pyplot is not None:
            pyplot.show()
        if tests is not None:
            return json.dumps(await _check(tests, environment, sources["main.py"], report))
        return None
    except BaseException as error:
        if _task.cancelling():
            return None
        # A program that ends itself has ended well, but before its tests.
        if isinstance(error, SystemExit) and tests is None:
            if error.code in (None, 0):
                return None
            if not isinstance(error.code, int):
                print(error.code, file=sys.stderr)
            return json.dumps({"diagnostics": []})
        tb = error.__traceback__
        # Frames of this file and of the parser come before the program's own.
        while tb is not None and tb.tb_frame.f_code.co_filename not in sources:
            tb = tb.tb_next
        sys.stderr.write("".join(traceback.format_exception(type(error), error, tb)))
        diagnostic = _diagnostic(error, sources)
        return json.dumps({"diagnostics": [diagnostic] if diagnostic else []})
    finally:
        # As `asyncio.run` does, a program ends its tasks with it. In a notebook they go on, but
        # for those of a cell that was stopped.
        left = environment.tasks()
        if cell:
            left = left - older if _task.cancelling() else set()
        for task in left:
            task.cancel()
        try:
            await asyncio.gather(*left, return_exceptions=True)
        finally:
            _display.show = _nowhere
            environment.leave()
            _reset_streams()
            _current = None
            if _sessions.get(session) is not environment:
                environment.close()


# What the interpreter holds before the first program stays: the collector passes over it.
gc.freeze()
