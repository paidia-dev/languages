"""What the Python package shows of a program without running it: the outputs `bytecode` and `tree`. Runs
once a reader looks at one of them, with the names of runner.py but in a namespace of its own (run.ts), so
that no name here takes the place of one there.

`listing(source, before)` is the bytecode as `dis` prints it, of the program and then of each class and
function in it: {"text", "mappings"}, where the mappings lead from an instruction to the part of the program
that it belongs to. It counts lines from the first one after the `before` hidden ones.
`tree(source, _)` is the syntax tree of `ast`: {"label", "range", "children"}, and so on for each child.

Both are JSON. {"diagnostics": [...]} says instead why a program does not compile, or cannot be shown.
"""

import dis
import typing

# How `dis` writes the code of a function among the constants: with its address.
_CODE = re.compile(r"(<code object .+?) at 0x[0-9a-f]+, file \"main\.py\", line \d+>")


def _look(show, source):
    """The JSON of what `show` makes of the program and its lines."""
    # No program is in, so none gets the warnings of this text, such as that of an unknown escape.
    _switch(None)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return json.dumps(show(source, _lines(source)))
    except (SyntaxError, ValueError, RecursionError, MemoryError) as error:
        deep = isinstance(error, (RecursionError, MemoryError))
        message = "The program is nested too deep to be shown." if deep else str(error)
        whole = {"range": _range(1, 0, 0), "severity": 1, "source": "python", "message": message}
        return json.dumps({"diagnostics": [_diagnostic(error, "main.py", source) or whole]})


def _span(lines, first, start, last, end):
    """The protocol's range of a place of Python's, which counts columns in bytes of UTF-8."""

    def at(line, column):
        before = lines[line - 1].encode("utf-8", "surrogatepass")[:column]
        before = before.decode("utf-8", "surrogatepass")
        return {"line": line - 1, "character": _utf16(before, len(before))}

    return {"start": at(first, start), "end": at(last, end)}


def listing(source, before):
    """The output `bytecode`."""

    def show(source, lines):
        text, mappings = [], []
        codes = [compile(source, "main.py", "exec", flags=_FLAGS, dont_inherit=True)]
        while codes:
            code = codes.pop(0)
            codes[:0] = [one for one in code.co_consts if isinstance(one, types.CodeType)]
            text += [*([""] if text else []), f"{code.co_qualname}:"]
            shown = dis.Bytecode(code, first_line=code.co_firstlineno - before)
            instructions = iter(shown)
            for line in shown.dis().splitlines():
                line = _CODE.sub(r"\1>", line)
                # It prints a line for each instruction, some after an empty one, and then a table.
                instruction = next(instructions, None) if line else None
                if instruction is not None:
                    first, last, start, end = instruction.positions
                    # What Python adds by itself has no place, or one without a length.
                    if first and end and (first, start) != (last, end):
                        here = {"line": len(text), "character": 0}
                        mappings.append(
                            {
                                "from": {"start": here, "end": {**here, "character": len(line)}},
                                "to": _span(lines, first, start, last, end),
                            }
                        )
                text.append(line)
        return {"text": "\n".join(text), "mappings": mappings}

    return _look(show, source)


# The nodes that are a word of the node above them: the `<` of a comparison, whether a name is read or set.
_WORDS = ast.operator, ast.unaryop, ast.boolop, ast.cmpop, ast.expr_context, ast.type_ignore
# The fields that say nothing to a reader.
_UNSAID = {"ctx", "kind", "simple", "type_comment", "str"}


def _nodes(kind):
    """Whether a field of this type holds nodes that the tree shows."""
    if isinstance(kind, type):
        return issubclass(kind, ast.AST) and not issubclass(kind, _WORDS)
    return any(map(_nodes, typing.get_args(kind)))


def _word(name, value, first):
    """What a node's label says of a field that holds no nodes, if anything."""
    if isinstance(value, list):
        return ", ".join(filter(None, (_word(name, one, True) for one in value)))
    if isinstance(value, ast.AST):
        return type(value).__name__
    if name == "conversion":
        return "" if value == -1 else f"!{chr(value)}"
    if isinstance(value, int):
        return f"{name}={value}" if value else ""
    return f"{'' if first else f'{name}='}{value}" if value else ""


def _constant(value):
    text = repr(value)
    return text if len(text) <= 100 else f"{text[:100]}…"


def _is_shown_node(node):
    """Not so where a dictionary has no key, for `**more`, and a function no parameters."""
    return node is not None and (not isinstance(node, ast.arguments) or any(vars(node).values()))


def tree(source, _):
    """The output `tree`."""

    def shown(node, field, lines):
        """A node, and under it the nodes of its fields, which are named if it has several."""
        kinds = type(node)._field_types
        named = sum(map(_nodes, kinds.values())) > 1
        words = [*([f"{field}:"] if field else []), type(node).__name__]
        begin = len(words)
        children = []
        for name, kind in kinds.items():
            value = getattr(node, name, None)
            if _nodes(kind):
                nodes = filter(_is_shown_node, value if isinstance(value, list) else [value])
                children += [shown(one, name if named else "", lines) for one in nodes]
            elif name == "value":
                words.append(_constant(value))
            elif name not in _UNSAID and (word := _word(name, value, len(words) == begin)):
                words.append(word)
        tree = {"label": " ".join(words)}
        if hasattr(node, "lineno"):
            tree["range"] = _span(
                lines, node.lineno, node.col_offset, node.end_lineno, node.end_col_offset
            )
        if children:
            tree["children"] = children
        return tree

    return _look(lambda source, lines: shown(ast.parse(source, "main.py"), "", lines), source)
