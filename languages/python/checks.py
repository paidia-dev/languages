"""The page's tests for the Python package's `check` output (docs/plan.md L67). Runs in the
namespace of runner.py, once a document with tests is checked.

`_check(tests, environment, source, report)` runs the text `tests` as the module `tests`, which sees every
name of the reader's program, and then its tests in the order of the file: functions whose name
starts with `test`, awaited if they are coroutines, and the test methods of `unittest.TestCase`
classes, run by `unittest` with their fixtures. `report(name)` says that a test begins,
`report(name, ok, message)` how it ended.
"""


def _shown(value):
    """`repr` of a value in a message: cut if it is long, and never an exception."""
    try:
        text = repr(value)
    except Exception:
        text = object.__repr__(value)
    return text if len(text) <= 1000 else f"{text[:1000]}…"


_OPERATORS = {
    ast.NotEq: "!=",
    ast.Lt: "<",
    ast.LtE: "<=",
    ast.Gt: ">",
    ast.GtE: ">=",
    ast.Is: "is",
    ast.IsNot: "is not",
    ast.In: "in",
    ast.NotIn: "not in",
}


def _is_constant(node):
    try:
        ast.literal_eval(node)
    except ValueError, TypeError, SyntaxError, MemoryError, RecursionError:
        return False
    return True


class _Assertions(ast.NodeTransformer):
    """`assert f(1) == 2` says what was expected and what came; Python's own message says nothing.

    The names it makes hold an `@`, which no name of a program does."""

    def visit_Assert(self, node):
        self.generic_visit(node)
        test, before = node.test, []
        operator = type(test.ops[0]) if isinstance(test, ast.Compare) else None
        if operator in (ast.Eq, *_OPERATORS) and len(test.ops) == 1:
            for name, side in ("@left", test.left), ("@right", test.comparators[0]):
                before.append(ast.Assign([ast.Name(name, ast.Store())], side))
            sides = [ast.Name("@left", ast.Load()), ast.Name("@right", ast.Load())]
            holds = ast.Compare(sides[0], test.ops, [sides[1]])
            if operator is ast.Eq:
                # The expected value is the one written out, and the second if both are or none is.
                first = _is_constant(test.left) and not _is_constant(test.comparators[0])
                said = ast.Call(ast.Name("@unequal", ast.Load()), sides if first else sides[::-1])
            else:
                words = [ast.Constant(ast.unparse(test)), ast.Constant(_OPERATORS[operator])]
                said = ast.Call(ast.Name("@fails", ast.Load()), [*words, *sides])
        else:
            holds = test
            said = ast.Constant(f"{ast.unparse(test)} does not hold")
        if node.msg is not None:
            said = ast.Call(ast.Name("@message", ast.Load()), [node.msg, said])
        made = [*before, ast.Assert(holds, said)]
        for statement in made:
            for part in ast.walk(statement):
                if isinstance(part, (ast.expr, ast.stmt)) and not hasattr(part, "lineno"):
                    ast.copy_location(part, node)
        return made


_WORDS = {
    "@unequal": lambda expected, got: f"expected {_shown(expected)}, got {_shown(got)}",
    "@fails": lambda text, operator, left, right: (
        f"{text} does not hold: {_shown(left)} {operator} {_shown(right)}"
    ),
    "@message": lambda message, said: f"{message}\n{said}",
}


def _said(error):
    """What a verdict says of the exception that ended a test."""
    if isinstance(error, AssertionError):
        return str(error) or "an assertion of the program does not hold"
    text = "".join(traceback.format_exception_only(error)).strip()
    # Before the message of a syntax error stands its line, which may be the reader's or the tests'.
    return text.splitlines()[-1] if isinstance(error, SyntaxError) else text


def _title(test):
    """The name the author gave a test: the first line of its docstring, or its own."""
    lines = (inspect.getdoc(test) or "").strip().splitlines()
    return lines[0].strip() if lines else test.__name__


def _results(unittest, report, failed):
    class Results(unittest.TestResult):
        """A verdict for each test method, with what each of its subtests says."""

        messages = None

        def name(self, test):
            return test.shortDescription() or getattr(test, "_testMethodName", str(test))

        def startTest(self, test):
            super().startTest(test)
            self.messages = []
            self.skipped_now = False
            report(self.name(test))

        def stopTest(self, test):
            super().stopTest(test)
            messages, self.messages = self.messages, None
            if messages or not self.skipped_now:
                report(self.name(test), not messages, "\n".join(messages))

        def add(self, test, error, about=""):
            failed(error)
            message = about + _said(error)
            if self.messages is None:
                # The fixture of a class or of the file: its tests do not run.
                report(self.name(test), False, message)
            else:
                self.messages.append(message)

        def addFailure(self, test, err):
            self.add(test, err[1])

        def addError(self, test, err):
            self.add(test, err[1])

        def addSubTest(self, test, subtest, err):
            if err is not None:
                self.add(test, err[1], f"{subtest._subDescription()} ")

        def addSkip(self, test, reason):
            self.skipped_now = True

        def addUnexpectedSuccess(self, test):
            self.messages.append("it was expected to fail")

    return Results()


async def _check(tests, environment, source, report):
    """What the reader's code raised in the tests, as diagnostics, and whether all tests ran."""
    sources = {"main.py": source}
    diagnostics = []

    def failed(error):
        diagnostic = _diagnostic(error, sources)
        if diagnostic is not None and diagnostic not in diagnostics:
            diagnostics.append(diagnostic)

    main = environment.main.__dict__
    module = types.ModuleType("tests")
    module.__dict__.update({n: v for n, v in main.items() if not n.startswith("__")})
    module.__dict__.update(_WORDS, __builtins__=builtins)
    sys.modules["tests"] = module
    try:
        for code in environment.compile(tests, "tests.py", False, _Assertions()):
            result = eval(code, module.__dict__)
            if code.co_flags & inspect.CO_COROUTINE:
                await result
    except BaseException as error:
        if _task.cancelling():
            raise
        failed(error)
        line = error.lineno if isinstance(error, SyntaxError) else None
        for frame in traceback.extract_tb(error.__traceback__):
            line = frame.lineno if frame.filename == "tests.py" else line
        report("tests.py", False, f"line {line}: {_said(error)}")
        return {"ended": False, "diagnostics": diagnostics}

    unittest = sys.modules.get("unittest")
    found = []
    for name, value in module.__dict__.items():
        if value is main.get(name) or getattr(value, "__module__", None) != "tests":
            continue
        if unittest and isinstance(value, type) and issubclass(value, unittest.TestCase):
            found.append((value.__firstlineno__, value))
        elif name.startswith("test") and inspect.isfunction(value):
            found.append((inspect.unwrap(value).__code__.co_firstlineno, value))
    results = _results(unittest, report, failed) if unittest else None
    skip = unittest.SkipTest if unittest else ()
    for _, test in sorted(found, key=lambda f: f[0]):
        if isinstance(test, type):
            names = unittest.defaultTestLoader.getTestCaseNames(test)
            lines = {n: inspect.unwrap(getattr(test, n)).__code__.co_firstlineno for n in names}
            unittest.TestSuite(map(test, sorted(names, key=lines.get))).run(results)
            continue
        report(_title(test))
        try:
            result = test()
            if inspect.iscoroutine(result):
                await result
        except skip:
            continue
        except BaseException as error:
            if _task.cancelling():
                raise
            failed(error)
            report(_title(test), False, _said(error))
        else:
            report(_title(test), True)
    return {"ended": True, "diagnostics": diagnostics}
