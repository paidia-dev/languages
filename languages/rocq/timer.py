"""Gives OCaml's `Unix.getitimer`, printed as WebAssembly text, an answer (modules/languages/rocq.nix).

Rocq's `Timeout` and its tactic `timeout` first ask how long the system's timer still runs. The
WebAssembly build of OCaml has no timer and raises an exception there, which Rocq reports as an anomaly. The
answer here is that a timer runs out in a moment: Rocq then counts on that one, which never comes, and runs
the command without its limit. The adapter says so (timeout.ts).

    wasm-tools print dllunix.wasm | python3 timer.py | wasm-tools parse -o dllunix.wasm
"""

import re
import sys

# A record of two floats, `it_interval' and `it_value': four words with the tag of such records.
BODY = """\
    (local i32)
    i32.const 4
    i32.const 254
    call $caml_alloc_small
    local.tee 1
    f64.const 0
    f64.store
    local.get 1
    f64.const 0x1p-100
    f64.store offset=8
    local.get 1
  )
"""

text, found = re.subn(
    r"(?m)^(  \(func \$unix_getitimer .*\n)(?:    .*\n)*  \)\n",
    lambda match: match[1] + BODY,
    sys.stdin.read(),
)
if found != 1:
    sys.exit("timer.py: no function `unix_getitimer'")
sys.stdout.write(text)
