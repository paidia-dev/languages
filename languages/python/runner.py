"""Runs a program for the Python package's run worker (run.ts), inside Pyodide.

`run(parts, emit, stdin, argv)` executes each (file name, source) of `parts` (a JSON text) in
order in one fresh namespace, as `__main__`. `emit(stream, text)` receives everything the
program writes to stdout and stderr, as it is written. `stdin` is the text `sys.stdin` reads
(`input()` too) and `argv` (a JSON list) the arguments after `main.py` in `sys.argv`. The answer is None when
the program ended normally, else a JSON text: {"diagnostics": [...]}, where a
diagnostic is the LSP's, at the line the exception came from.

Top-level `await` works. A top-level `asyncio.run(x)` runs as `await x`: the
program is already inside Pyodide's event loop, which `asyncio.run` refuses.

`emit("image", svg)` receives a figure the program shows (`plt.show()`, backend.py), which
`install(backend)` makes matplotlib's backend before the first run.
"""

import ast
import builtins
import inspect
import io
import json
import linecache
import os
import pathlib
import re
import sys
import sysconfig
import traceback
import types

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
    """A text stream that hands every write to `emit`, unbuffered."""

    def __init__(self, emit, name):
        self._emit = emit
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
        if text:
            self._emit(self._name, text)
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


def _compile(source, filename):
    tree = ast.parse(source, filename, "exec")
    tree = ast.fix_missing_locations(_RunToAwait().visit(tree))
    return compile(tree, filename, "exec", flags=_FLAGS, dont_inherit=True)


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


def _forget(before):
    """Removes the modules the program added, unless they are the standard library's or a package's."""
    for name in set(sys.modules) - before:
        module = sys.modules.get(name)
        path = getattr(module, "__file__", None)
        if path is not None and not path.startswith(_KEPT):
            sys.modules.pop(name, None)


def _nowhere(svg):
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


async def run(parts, emit, stdin="", argv="[]"):
    parts = [(name, source) for name, source in json.loads(parts)]
    sources = dict(parts)
    for name, source in parts:
        linecache.cache[name] = (len(source), None, _lines(source), name)
    namespace = {"__name__": "__main__", "__builtins__": builtins, "__doc__": None}
    before = set(sys.modules)
    saved = sys.stdout, sys.stderr, sys.stdin, sys.argv
    sys.stdout, sys.stderr = _Stream(emit, "stdout"), _Stream(emit, "stderr")
    sys.stdin = io.StringIO(stdin)
    sys.argv = ["main.py", *json.loads(argv)]
    _display.show = lambda svg: emit("image", svg)
    try:
        for name, source in parts:
            result = eval(_compile(source, name), namespace)
            if inspect.iscoroutine(result):
                await result
        return None
    except SystemExit as error:
        if error.code in (None, 0):
            return None
        if not isinstance(error.code, int):
            print(error.code, file=sys.stderr)
        return json.dumps({"diagnostics": []})
    except BaseException as error:
        tb = error.__traceback__
        # Frames of this file and of the parser come before the program's own.
        while tb is not None and tb.tb_frame.f_code.co_filename not in sources:
            tb = tb.tb_next
        sys.stderr.write("".join(traceback.format_exception(type(error), error, tb)))
        diagnostic = _diagnostic(error, sources)
        return json.dumps({"diagnostics": [diagnostic] if diagnostic else []})
    finally:
        sys.stdout, sys.stderr, sys.stdin, sys.argv = saved
        _display.show = _nowhere
        # A figure the program made and did not show, or a setting it changed, is not the next
        # run's: matplotlib stays loaded between runs (_KEPT).
        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is not None:
            pyplot.close("all")
            sys.modules["matplotlib"].rc_file_defaults()
        for name in sources:
            linecache.cache.pop(name, None)
        _forget(before)
