"""Makes what the ARM package's instructions are compared with (reference.ts): what LLVM's own
tools and the emulator Unicorn give for the same texts and words.

    python3 reference.py <package-dir> <old.jsonl> <words> <out.jsonl>

It needs `llvm-mc` and `ld.lld` of the package's LLVM on the PATH, and Unicorn for Python. The
programs and the refused statements are those of `old.jsonl`. The words are of every form LLVM names,
`words` of each at most, out of a million random ones that ASim or LLVM may know.

After a change of ASim, or of LLVM's first two numbers, in this directory (a later release of the same
two mends mistakes and brings no instruction; `arm64-reference` still holds the package's LLVM to the file):

    python3 reference.py <package-dir> reference.jsonl 300 all.jsonl
    node reference.ts <package-dir> all.jsonl     # prints the forms for forms.ts
    python3 reference.py <package-dir> reference.jsonl 2 new.jsonl

The last one takes only the forms of forms.ts, and its file replaces reference.jsonl.
"""

import json
import pathlib
import random
import re
import subprocess
import sys
import tempfile

import unicorn
from unicorn import arm64_const as arm

STACK, GAP = 64 * 1024, 4096  # as in machine.ts
SIZE, PC = 0x1000, 0x800  # the memory of a single word, and its place
# The byte at the end makes the linker write out the zeros of `.bss`, too.
SECTIONS = " ".join(f".{s} : {{ *(.{s} .{s}.*) }}" for s in ("text", "rodata", "data", "bss"))
SCRIPT = (
    f"SECTIONS {{ . = 0; {SECTIONS} .end : {{ BYTE(0) }} /DISCARD/ : {{ *(.note* .comment*) }} }}"
)
X = [getattr(arm, f"UC_ARM64_REG_X{i}") for i in range(31)]
SP, FLAGS = arm.UC_ARM64_REG_SP, arm.UC_ARM64_REG_NZCV
# `ldr w0, label` and the like, which reach out of the memory unless the distance is small.
LITERALS = (0x18000000, 0x58000000, 0x98000000)


def link(text: str) -> bytes | None:
    """The memory a program starts with, or None if LLVM refuses it."""
    with tempfile.TemporaryDirectory() as name:
        at = pathlib.Path(name)
        (at / "a.s").write_text(text)
        (at / "a.ld").write_text(SCRIPT)
        for command in (
            ["llvm-mc", "-triple=aarch64-none-elf", "-filetype=obj", "-o", "a.o", "a.s"],
            ["ld.lld", "-T", "a.ld", "-e", "0", "--oformat=binary", "-o", "a.bin", "a.o"],
        ):
            if subprocess.run(command, cwd=at, capture_output=True).returncode:
                return None
        return (at / "a.bin").read_bytes()[:-1]


def machine(size: int) -> unicorn.Uc:
    uc = unicorn.Uc(unicorn.UC_ARCH_ARM64, unicorn.UC_MODE_ARM)
    uc.mem_map(0, -(-size // 4096) * 4096)
    return uc


def program(text: str) -> dict:
    """The program's memory, and what it leaves at its `hlt`."""
    image = link(text)
    assert image is not None, text
    end = -(-(len(image) + GAP) // 16) * 16 + STACK
    uc = machine(end)
    uc.mem_write(0, image)
    uc.reg_write(SP, end)
    uc.reg_write(FLAGS, 0)
    try:
        uc.emu_start(0, 0xFFFFFFF0, count=100_000)
    except unicorn.UcError:
        pass
    stop = uc.reg_read(arm.UC_ARM64_REG_PC)
    assert int.from_bytes(uc.mem_read(stop, 4), "little") >> 21 == 0b11010100010, text
    after = bytes(uc.mem_read(0, len(image)))
    return {
        "text": text,
        "image": image.hex(),
        "after": None if after == image else after.hex(),
        "stop": stop,
        "x": {f"x{i}": hex(v) for i, r in enumerate(X) if (v := uc.reg_read(r))},
        "sp": end - uc.reg_read(SP),
        "nzcv": uc.reg_read(FLAGS) >> 28,
    }


def named_words(asim: str) -> dict[str, list[tuple[int, str]]]:
    """Random words with their text, by LLVM's names of their forms."""
    words = set()
    for pattern in re.findall(r'pattern: *"([01A-Za-z]{32})"', asim):
        fixed = int(re.sub("[^1]", "0", pattern), 2)
        free = int("".join("0" if c in "01" else "1" for c in pattern), 2)
        for _ in range(min(20_000, 4 << free.bit_count())):
            words.add(fixed | random.getrandbits(32) & free)
    # By the bits 25 to 28: immediates, branches and the system, loads and stores, registers.
    for group in (8, 9, 10, 11, 4, 12, 5, 13):
        for _ in range(40_000):
            words.add(random.getrandbits(32) & 0xE1FFFFFF | group << 25)
    for base in LITERALS:
        for _ in range(1000):
            words.add(base | (random.randrange(-200, 200) & 0x7FFFF) << 5 | random.randrange(32))
    listed = subprocess.run(
        ["llvm-mc", "-triple=aarch64-none-elf", "-disassemble", "-show-inst", "-show-encoding"],
        input="".join(
            " ".join(f"0x{b:02x}" for b in w.to_bytes(4, "little")) + "\n" for w in sorted(words)
        ),
        capture_output=True,
        text=True,
    ).stdout
    found = {}
    for text, code, form in re.findall(
        r"^\t(.*?)\s*// encoding: \[(.*?)\].*?<MCInst #\d+ (\w+)", listed, re.MULTILINE | re.DOTALL
    ):
        word = int.from_bytes(bytes(int(b, 16) for b in code.split(",")), "little")
        found.setdefault(form, []).append((word, text.replace("\t", " ")))
    return found


def is_open(form: str, word: int) -> bool:
    """Whether the processor's manual leaves open what the word does; the assembler refuses it."""
    base, first, second = word >> 5 & 31, word & 31, word >> 10 & 31
    pair = word >> 27 & 7 == 5
    moves = base != 31 and form.endswith(("pre", "post"))
    return (
        moves
        and (first == base or pair and second == base)
        or form.startswith("LDP")
        and first == second
    )


def random_state(k: int) -> dict:
    special = [
        0,
        1,
        2,
        31,
        33,
        63,
        0x7F,
        0xFF,
        *(2**n - 1 for n in (31, 32, 63, 64)),
        2**31,
        2**63,
        2**64 - 8,
    ]

    def value() -> int:
        chance = random.random()
        if k % 2 and chance < 0.7:
            return random.randrange(0x400, 0xC00)
        return random.choice(special) if chance < 0.8 else random.getrandbits(64)

    return {
        "x": [value() for _ in X],
        "sp": random.randrange(0x40, 0xC0) * 16,
        "nzcv": random.randrange(16),
    }


def run_word(uc: unicorn.Uc, word: int, state: dict, memory: bytes) -> dict | None:
    """What the word changes, or None if it faults or writes over itself."""
    before = memory[:PC] + word.to_bytes(4, "little") + memory[PC + 4 :]
    uc.ctl_remove_cache(PC, PC + 4)
    uc.mem_write(0, before)
    for register, value in zip(X, state["x"]):
        uc.reg_write(register, value)
    uc.reg_write(SP, state["sp"])
    uc.reg_write(FLAGS, state["nzcv"] << 28)
    try:
        uc.emu_start(PC, 0xFFFFFFFFFFFFFFF0, count=1)
    except unicorn.UcError as error:
        if error.errno != unicorn.UC_ERR_FETCH_UNMAPPED:  # That is a branch, which ran.
            return None
    after = bytes(uc.mem_read(0, SIZE))
    if after[PC : PC + 4] != before[PC : PC + 4]:
        return None
    return {
        "x": {i: hex(v) for i, r in enumerate(X) if (v := uc.reg_read(r)) != state["x"][i]},
        "sp": uc.reg_read(SP),
        "nzcv": uc.reg_read(FLAGS) >> 28,
        "pc": hex(uc.reg_read(arm.UC_ARM64_REG_PC)),
        "bytes": {i: after[i] for i in range(SIZE) if after[i] != before[i]}
        if after != before
        else {},
    }


def main(package: str, old: str, count: int, out: str) -> None:
    random.seed(1)
    here = pathlib.Path(__file__).parent
    listed = (
        re.search(r"RAN = `([^`]*)`", (here / "forms.ts").read_text())[1].split()
        if count < 10
        else None
    )
    version = re.search(
        r"LLVM version (\S+)",
        subprocess.run(["llvm-mc", "--version"], capture_output=True, text=True).stdout,
    )[1]
    result = [
        {"source": f"Made by reference.py with LLVM {version} and Unicorn {unicorn.__version__}."}
    ]

    entries = [json.loads(line) for line in pathlib.Path(old).read_text().splitlines()]
    result += [program(entry["text"]) for entry in entries if "image" in entry]
    for entry in entries:
        if "refused" in entry:
            assert link(entry["text"]) is None, entry["text"]
            result.append(entry)

    memory = random.randbytes(SIZE)
    states = [random_state(k) for k in range(8)]
    shown = [{**state, "x": [hex(v) for v in state["x"]]} for state in states]
    result.append({"memory": memory.hex(), "pc": PC, "states": shown})
    uc = machine(SIZE)
    uc.emu_start(PC, PC, count=1)
    for form, words in sorted(named_words((pathlib.Path(package) / "asim.js").read_text()).items()):
        if listed is not None and form not in listed:
            continue
        found = 0
        for word, text in random.sample(words, len(words)):
            k = random.randrange(8)
            if found == count:
                break
            if is_open(form, word) or not (changed := run_word(uc, word, states[k], memory)):
                continue
            result.append({"form": form, "is": text, "word": word, "state": k, **changed})
            found += 1
        if found < min(count, len(words)):
            print(f"{form}: {found} words that run, of {len(words)}")
    pathlib.Path(out).write_text(
        "".join(json.dumps(r, separators=(",", ":")) + "\n" for r in result)
    )


main(sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4])
