"""The steps of a program, for the Python package's output `steps` (run.ts). Runs in the namespace of
runner.py, once a reader opens that output.

`_Steps(source, name, page)` watches the program `source`, the file `name`, whose lines from `page.first` to
`page.last` the reader sees. `page.places(text)` gets what a step may be: for each of these lines the statement
there, as JSON (`_place`). `page.tell(text)` hears of each place that the program comes to, as ../frames.ts has
it, and says whether it goes on. `page.end()` says that an error ended the program: what comes then is about that.

It listens to `sys.monitoring` (PEP 669), and to the program's own functions alone. So a library runs at its full
speed, and a program that sets a trace function has its own. What holds no statements is a part of the one it is
in: a lambda, a comprehension. So is the body of a class.
"""

import collections
import enum

_COMPOUND = "body", "orelse", "finalbody", "handlers", "cases"
# The statements that only say something to Python.
_QUIET = ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Import, ast.ImportFrom, ast.Try, ast.TryStar
_QUIET = *_QUIET, ast.Global, ast.Nonlocal, ast.Pass


def _is_quiet(node):
    return (
        isinstance(node, _QUIET)
        or (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant))
        or (isinstance(node, ast.AnnAssign) and node.value is None)
    )


def _header(node, lines):
    """Where a statement begins and ends, by line and column: one that holds others ends at its `:`."""
    begin = (getattr(node, "decorator_list", None) or [node])[0]
    if isinstance(node, ast.match_case):
        line = node.pattern.lineno
        begin = line, len(lines[line - 1]) - len(lines[line - 1].lstrip())
    else:
        begin = begin.lineno, node.col_offset
        if not hasattr(node, "body") and not hasattr(node, "cases"):
            return begin, (node.end_lineno, node.end_col_offset)
    parts = [one for name, one in ast.iter_fields(node) if name not in _COMPOUND]
    parts = [one for part in parts for one in (part if isinstance(part, list) else [part]) if isinstance(one, ast.AST)]
    ends = [(one.end_lineno, one.end_col_offset) for part in parts for one in ast.walk(part) if hasattr(one, "end_lineno")]
    if not isinstance(node, ast.match_case):
        # Under its decorators.
        ends.append((node.lineno, node.col_offset))
    line, column = max(ends)
    return begin, (line, lines[line - 1].find(b":", column) + 1 or len(lines[line - 1]))


def _statements(source):
    """The statement of each line that has one: where it begins and ends, and whether it is quiet.

    Those that share a line are one."""
    lines = [line.rstrip("\r\n").encode("utf-8", "surrogatepass") for line in _lines(source)]
    found = {}
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.stmt | ast.ExceptHandler | ast.match_case):
            begin, end = _header(node, lines)
            quiet = _is_quiet(node)
            for old in [found[line] for line in range(begin[0], end[0] + 1) if line in found]:
                begin, end, quiet = min(begin, old[0]), max(end, old[1]), quiet and old[2]
            for line in range(begin[0], end[0] + 1):
                found[line] = begin, end, quiet
    return lines, found


# What a value may take: its characters, the items of a collection in it, and how deep it goes.
_LENGTH, _ITEMS, _DEPTH = 200, 20, 6
_FUNCTIONS = types.FunctionType, types.BuiltinFunctionType, types.MethodType
_BRACKETS = {list: "[]", tuple: "()", dict: "{}", set: "{}", frozenset: "{}", collections.deque: "[]"}
_ADDRESS = re.compile(r" at 0x[0-9a-f]+")


def _attributes(value):
    """The attributes of an object whose class the program defines, or None for another.

    Read past what the class itself says of them: to look at a program changes nothing in it."""
    if type(value).__module__ != "__main__" or isinstance(value, BaseException | enum.Enum):
        return None
    found = {}
    for kind in reversed(type(value).__mro__):
        slots = vars(kind).get("__slots__", ())
        for name in [slots] if isinstance(slots, str) else slots:
            with contextlib.suppress(AttributeError):
                found[name] = object.__getattribute__(value, name)
    with contextlib.suppress(AttributeError):
        found |= object.__getattribute__(value, "__dict__")
    return found


class _Text:
    """The text of a value, `said`, as far as it is shown, and in `note` how much there is if that is not all."""

    def __init__(self, value):
        self._left = _LENGTH
        # The collections and the objects that the part being written is in.
        self._inside = []
        # Of the part that ended last, at the end the whole: whether it has more than is written. Of a collection or an
        # object, as ../frames.ts has it: how many values are written in it, and `-` if they have no numbers.
        self._is_cut = False
        self.count = self.first = ""
        self.said = self._of(value)
        self.note = ""
        if self._is_cut and isinstance(value, (str, bytes, *_BRACKETS)):
            words = "characters" if isinstance(value, str) else "bytes" if isinstance(value, bytes) else "items"
            self.note = f"{len(value):,} {words}"

    def _cut(self, text, end=""):
        if len(text) <= _LENGTH:
            return text
        self._is_cut = True
        return f"{text[:_LENGTH]}…{end}"

    def _of(self, value):
        name = type(value).__name__
        base = next((one for one in _BRACKETS if isinstance(value, one)), None)
        if isinstance(value, enum.Enum):
            return f"{name}.{value._name_}"
        if isinstance(value, _FUNCTIONS):
            return "lambda" if value.__name__ == "<lambda>" else f"function {value.__name__}"
        if isinstance(value, type):
            return f"class {value.__name__}"
        if isinstance(value, str | bytes):
            text = repr(value[: _LENGTH + 1])
            return self._cut(text, end=text[-1])
        attributes = None if base else _attributes(value)
        if base is None and attributes is None:
            try:
                text = repr(value)
            except Exception:
                text = f"{name}(…)"
            return self._cut(" ".join(_ADDRESS.sub("", text).split()))
        if attributes == {}:
            return f"{name}()"
        if self._left < 0 or len(self._inside) == _DEPTH or any(one is value for one in self._inside):
            return "…" if type(value) in _BRACKETS else f"{name}(…)"
        self._inside.append(value)
        if base is None:
            text = f"{name}({self._parts((f"{key}=", one) for key, one in attributes.items())})"
        elif names := base is tuple and getattr(value, "_fields", None):
            text = f"{name}({self._parts((f"{key}=", one) for key, one in zip(names, value))})"
        else:
            if base is dict:
                parts = self._parts((f"{self._of(key)}: ", one) for key, one in dict.items(value))
            else:
                parts = self._parts(("", one) for one in base.__iter__(value))
            if base is tuple and len(value) == 1:
                parts += ","
            begin, end = _BRACKETS[base]
            text = f"{begin}{parts}{end}" if parts or base not in (set, frozenset) else ""
            # What Python writes without the name of its type.
            if type(value) is not base or base in (frozenset, collections.deque) or not text:
                text = f"{name}({text})"
        self._inside.pop()
        self.first = "" if base in (list, tuple, collections.deque) and not names else "-"
        return text

    def _parts(self, parts):
        """The first parts of a collection, each a word before it and a value."""
        texts, is_cut = [], False
        for word, value in parts:
            if is_cut := len(texts) == _ITEMS or self._left < 0:
                texts.append("…")
                break
            texts.append(word + self._of(value))
            self._left -= len(texts[-1]) + 2
        self._is_cut = is_cut
        self.count = str(len(texts))
        return ", ".join(texts)


_events = sys.monitoring.events
# None of the numbers that Python gives to a debugger, a profiler and the like.
_TOOL = 4
_WATCHED = _events.PY_START | _events.LINE | _events.PY_RETURN | _events.PY_YIELD | _events.PY_RESUME
_AWAITING = inspect.CO_COROUTINE | inspect.CO_ITERABLE_COROUTINE | inspect.CO_ASYNC_GENERATOR
# The calls that are shown, the innermost ones.
_CALLS = 6


def _stored(node):
    """The names that a part of the program sets."""
    return {one.id for one in ast.walk(node) if isinstance(one, ast.Name) and isinstance(one.ctx, ast.Store)}


class _Steps:
    def __init__(self, source, name, page):
        self._name, self._page = name, page
        lines, self._found = _statements(source)
        tree = ast.parse(source)
        imports = [one for one in ast.walk(tree) if isinstance(one, ast.Import | ast.ImportFrom)]
        # The names that the program only imports, and those that the bodies of its classes set.
        self._stored = _stored(tree)
        self._imported = {one.asname or one.name.partition(".")[0] for node in imports for one in node.names}
        self._imported -= self._stored
        # The modules of `from … import *`, whose names are known once they are there.
        self._stars = {node.module for node in imports if any(one.name == "*" for one in node.names)}
        self._class_names = {
            node.name: set().union(*(_stored(one) for one in node.body if isinstance(one, ast.Assign | ast.AnnAssign)))
            for node in tree.body
            if isinstance(node, ast.ClassDef)
        }
        # By the `id` of its frame, the number of each call, and where the statement that it runs begins.
        self._count = itertools.count(1)
        self._numbers, self._current = {}, {}
        # The text may end with an empty line, which Python does not count.
        last = min(page.last, len(lines))
        page.places(json.dumps([self._place(lines, line) for line in range(page.first, last + 1)]))

    def _place(self, lines, line):
        """[title, line, character, line, character, whether it is quiet], as the protocol counts, or None."""
        text = lines[line - 1]
        whole = (line, len(text) - len(text.lstrip())), (line, len(text.rstrip())), False
        begin, end, quiet = self._found.get(line, whole)
        if begin == end:
            return None
        title = lines[begin[0] - 1][begin[1] : end[1] if begin[0] == end[0] else None].decode("utf-8", "replace")
        places = [
            part
            for row, column in (begin, end)
            for part in (row - 1, len(lines[row - 1][:column].decode("utf-8", "replace").encode("utf-16-le")) // 2)
        ]
        return [title if begin[0] == end[0] else f"{title} …", *places, quiet]

    def watch(self, code):
        """Listens to the functions in `code`, and to it."""
        if self._is_watched(code):
            sys.monitoring.set_local_events(_TOOL, code, _WATCHED)
        for one in code.co_consts:
            if isinstance(one, types.CodeType):
                self.watch(one)

    def _is_watched(self, code):
        if code.co_filename != self._name:
            return False
        if code.co_name == "<module>":
            return True
        is_function = code.co_flags & inspect.CO_OPTIMIZED and not code.co_name.startswith(("<", "__annotate__"))
        return is_function and self._page.first <= code.co_firstlineno <= self._page.last

    def _outward(self, frame):
        """The frames that are watched, the innermost first."""
        while frame is not None:
            if self._is_watched(frame.f_code):
                yield frame
            frame = frame.f_back

    def started(self, frame, _offset):
        # Another call may have had this frame's `id`.
        self._numbers[id(frame)] = next(self._count)
        self._current.pop(id(frame), None)

    def came(self, frame, line):
        """A line begins: a statement, or the next line of one, or the next time round in a comprehension."""
        begin = self._found[line][0] if line in self._found else (line, 0)
        now = self._current.get(id(frame))
        if now is None or now[0] != begin or now[1] == frame.f_lasti:
            self._current[id(frame)] = begin, frame.f_lasti
            self._tell(frame, line, False)

    def resumed(self, frame, _offset):
        self._tell(frame, frame.f_lineno, True)

    def returned(self, frame, _offset, value):
        self._leave(frame, "returns", value)

    def yielded(self, frame, _offset, value):
        self._leave(frame, "yields", None if frame.f_code.co_flags & _AWAITING else value)

    def _leave(self, frame, word, value):
        """A call gives a value, and its caller goes on with the statement that it was in."""
        caller = next(self._outward(frame.f_back), None)
        self._tell(frame, caller.f_lineno if caller else 0, True, *([] if value is None else [(word, value)]))

    def _tell(self, frame, line, begun, *given):
        """The program comes to `line`, where a statement may have `begun`, or to 0: it leaves what is watched.

        `given` is what the innermost call returns."""
        calls = [one for one in self._outward(frame) if one.f_code.co_name != "<module>"]
        names = _inside.main.__dict__
        lines = [f"{line}\t{begun:d}\t{max(len(calls) - _CALLS, 0)}", "\t0\tProgram"]
        lines += self._variables([*names.items(), *self._of_classes(names)])
        calls = calls[:_CALLS]
        for one in reversed(calls):
            code = one.f_code
            lines.append(f"\t{self._numbers[id(one)]}\t{code.co_qualname.rpartition("<locals>.")[2]}")
            lines += self._variables(
                (name, value)
                for name, value in one.f_locals.items()
                # One of the function around it is shown there, while that runs.
                if name not in code.co_freevars or not any(name in o.f_code.co_cellvars for o in calls)
            )
            if one is frame:
                lines += self._variables(given)
        if not self._page.tell("\n".join(lines)):
            # As Stop does it.
            _inside.stopped = True
            raise asyncio.CancelledError

    def _of_classes(self, names):
        """What the program's classes hold themselves, but for what their objects start with."""
        for name, own in self._class_names.items():
            one = names.get(name)
            if isinstance(one, type) and not issubclass(one, enum.Enum | tuple):
                fields = vars(one).get("__dataclass_fields__", ())
                for key, value in vars(one).items():
                    if key in own and key not in fields:
                        yield f"{name}.{key}", value

    def _variables(self, variables):
        """A line for each variable, as ../frames.ts has it: its name and its value first."""
        for one in [one for one in self._stars if one in sys.modules]:
            self._stars.remove(one)
            names = vars(sys.modules[one])
            self._imported |= set(names.get("__all__", names)) - self._stored
        for name, value in variables:
            if name in self._imported or name.startswith(".") or (name.startswith("__") and name.endswith("__")):
                continue
            if isinstance(value, types.ModuleType):
                continue
            # A function or a class under its own name: the program's text says what it is.
            if isinstance(value, (*_FUNCTIONS, type)) and value.__name__ == name:
                continue
            text = _Text(value)
            is_shared = isinstance(value, _SHARED) or _attributes(value) is not None
            shared = str(id(value)) if is_shared else ""
            yield "\t".join([name, text.said, text.note, shared, text.count, text.first])


# Two variables with the same of these see each other's changes.
_SHARED = list, dict, set, bytearray, collections.deque


def _listen(event, handle):
    """Has the program that computes hear of an event."""

    def heard(_code, *given):
        steps = _inside and _inside.steps
        if steps is not None:
            handle(steps, sys._getframe(1), *given)

    sys.monitoring.register_callback(_TOOL, event, heard)


sys.monitoring.use_tool_id(_TOOL, "steps")
_listen(_events.PY_START, _Steps.started)
_listen(_events.LINE, _Steps.came)
_listen(_events.PY_RETURN, _Steps.returned)
_listen(_events.PY_YIELD, _Steps.yielded)
_listen(_events.PY_RESUME, _Steps.resumed)
