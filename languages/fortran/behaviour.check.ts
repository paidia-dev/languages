/**
 * Checks what a Fortran program may do in the playground, the checks and patches of ours
 * (./compiler/checks.cpp, modules/languages/_fortran/flang.patch), what Flang has not got, the other
 * outputs, hidden code before the reader's, programs that run at once, and the editor. Run by the
 * `fortran-behaviour` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/fortran/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Produced, type ProduceOptions, startPackage } from "@paidia/core/conformance";
import { composeDocument } from "@paidia/core/data";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir);

type Given = { stdin?: string; argv?: string[]; setup?: string };
let documents = 0;

async function produce(
  output: string,
  code: string,
  { setup = "", ...given }: Given = {},
  options: ProduceOptions = { timeoutMs: 120_000 },
): Promise<Produced> {
  const { text, firstLine } = composeDocument({ setup, prelude: "", code }, pkg.manifest);
  const uri = pkg.open(text, { uri: `playground:///check/${documents++}.f90` });
  const trigger = output === "run" ? "run" : "change";
  try {
    return await pkg.produce(
      { output, textDocument: { uri, text, firstLine }, trigger, ...given },
      options,
    );
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

/** What a run wrote, on both streams, without colours, and the lines its items name, from 1. */
function shown({ status, items }: Produced) {
  const text = { stdout: "", stderr: "" };
  const lines: number[] = [];
  for (const { kind, data, source } of items) {
    if (kind !== "text/x-ansi") continue;
    const { stream, text: said } = data as { stream: "stdout" | "stderr"; text: string };
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
    text[stream] += said.replace(/\x1b\[[\d;]*m/g, "");
    const range = source as { start: { line: number } } | undefined;
    if (range) lines.push(range.start.line + 1);
  }
  return { status, out: text.stdout, err: text.stderr, lines };
}

const main = (body: string, contained = "") =>
  `program p\n  implicit none\n${body}\n${contained === "" ? "" : `contains\n${contained}\n`}end program p\n`;
const run = async (text: string, given?: Given, options?: ProduceOptions) =>
  shown(await produce("run", text, given, options));
const ok = (out: string) => ({ status: "ok", out, err: "", lines: [] });

/** A run that ends with an error: what it printed before, why it ended, and the lines it names. */
const fails = async (text: string, out: string, why: RegExp, lines?: number[], given?: Given) => {
  const ran = await run(text, given);
  assert.deepEqual([ran.status, ran.out], ["error", out], ran.err);
  assert.match(ran.err, why);
  if (lines) assert.deepEqual(ran.lines, lines, ran.err);
};

const checks: [name: string, check: () => Promise<void>][] = [
  [
    "input text and arguments reach the program",
    async () => {
      const text = main(
        '  character(20) :: name, a\n  integer :: n, st\n  read (*, *) n, name\n  read (*, *, iostat=st) n\n  call get_command_argument(2, a)\n  print "(i0, 3(1x, a), 1x, l1)", command_argument_count(), trim(name), trim(a), "é", st < 0',
      );
      assert.deepEqual(
        await run(text, { stdin: "4 'Ada L'\n", argv: ["one", "two words"] }),
        ok("2 Ada L two words é T\n"),
      );
      await fails(main("  integer :: n\n  read (*, *) n"), "", /End of file/i, [4]);
    },
  ],
  [
    "a program without an input text asks the reader for each line",
    async () => {
      const asking = await startPackage(dir, {
        roles: ["outputs"],
        variant: 0,
        features: { input: ["2", "3 4"] },
      });
      const uri = asking.open(
        main(
          '  integer :: n, a(2), st\n  write (*, "(a)", advance="no") "How many? "\n  read (*, *) n\n  read (*, *) a(:n)\n  read (*, *, iostat=st) n\n  print *, sum(a), st < 0',
        ),
        { uri: "playground:///check/asks.f90" },
      );
      const ran = await asking.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      await asking.close();
      assert.deepEqual(shown(ran), ok("How many?  7 T\n"));
    },
  ],
  [
    "a line on the standard error has its end with it, whatever is printed next",
    async () => {
      const { items } = await produce(
        "run",
        main('  write (0, *) "one"\n  print *, "two"\n  write (0, *) "three"'),
      );
      assert.deepEqual(
        items.map(({ data }) => (data as { text: string }).text),
        [" one\n", " two\n", " three\n"],
      );
    },
  ],
  [
    "a program ends with its status, and says so",
    async () => {
      await fails(main("  print *, 1\n  stop 3"), " 1\n", /^Fortran STOP: code 3\n+$/, []);
      assert.equal((await run(main("  stop"))).status, "ok");
      await fails(main('  error stop "no " // "way"'), "", /^Fortran ERROR STOP: no way\n$/);
      await fails(main("  call exit(4)"), "", /^The program ended with exit status 4\.\n$/);
    },
  ],
  [
    "an index or a section outside an array ends it, with the numbers and the place",
    async () => {
      await fails(
        main('  integer :: a(3), i\n  i = 4\n  print *, "before"\n  a(i) = 1\n  print *, a'),
        " before\n",
        /\(main\.f90:6\): index 4 is outside dimension 1 of `a`, 1:3\n$/,
        [6],
      );
      await fails(
        main("  real :: b(2, 0:2) = 0\n  integer :: n = 3\n  print *, sum(b(:, 1:n))"),
        "",
        /the section 1:3 is outside dimension 2 of `b`, 0:2/,
        [5],
      );
      await fails(
        main(
          '  character(5) :: s = "abcde"\n  integer :: n = 7\n  print *, s(n:3), s(4:5)\n  if (s(4:n) == "de") print *, n',
        ),
        " de\n",
        /the substring 4:7 is outside `s`, 1:5/,
        [6],
      );
    },
  ],
  [
    "arrays that do not have the same shape do not meet",
    async () => {
      const two =
        "  integer, allocatable :: a(:), b(:)\n  integer :: c(2)\n  a = [1, 2, 3]\n  b = [1, 2]\n";
      const wrong = /dimension 1 of `[abc]` has size \d, and that of the array it meets \d/;
      for (const line of ["a(:) = b", "c = a + b", "where (a > 1) a = b", "print *, count(a == b)"])
        await fails(main(`${two}  ${line}`), "", wrong, [7]);
      await fails(
        main("  integer :: a(3) = 1, i, n = 5\n  a = a + [(i, i=1, n)]\n  print *, a"),
        "",
        /dimension 1 of an expression has size 5, and that of the array it meets 3/,
        [4],
      );
      // An array that may be absent is none of an elemental call's then.
      assert.deepEqual(
        await run(
          main(
            "  call show([1, 2])\n  call show([1, 2], [3, 4])",
            "  elemental integer function add(a, b)\n    integer, intent(in) :: a\n    integer, optional, intent(in) :: b\n    add = a\n    if (present(b)) add = a + b\n  end function add\n  subroutine show(x, y)\n    integer, intent(in) :: x(:)\n    integer, optional, intent(in) :: y(:)\n    print *, add(x, y)\n  end subroutine show",
          ),
        ),
        ok(" 1 2\n 4 6\n"),
      );
      // An allocatable takes the shape of what it is given.
      assert.deepEqual(await run(main(`${two}  a = b\n  print "(i0)", size(a)`)), ok("2\n"));
      await fails(
        main(
          "  integer, target :: a(5) = 1\n  integer, pointer :: p(:, :)\n  integer :: n = 3\n  p(1:n, 1:2) => a\n  print *, p",
        ),
        "",
        /a pointer to 6 elements has an array of 5 as its target/,
        [6],
      );
    },
  ],
  [
    "a pointer without a target and an array that is not allocated are not used",
    async () => {
      await fails(
        main(
          '  type :: node\n    integer :: value = 7\n    type(node), pointer :: next => null()\n  end type node\n  type(node), target :: first\n  type(node), pointer :: cur\n  cur => first\n  print "(i0)", cur%value\n  cur => cur%next\n  print "(i0)", cur%value',
        ),
        "7\n",
        /`cur` is not allocated or has no target/,
        [12],
      );
      await fails(
        main("  real, allocatable :: a(:)\n  a(2) = 1"),
        "",
        /`a` is not allocated or has no target/,
        [4],
      );
      await fails(
        main(
          "  integer, pointer :: n => null()\n  call show(n)",
          "  subroutine show(i)\n    integer, intent(in) :: i\n    print *, i\n  end subroutine show",
        ),
        "",
        /`n` is not allocated or has no target/,
        [4],
      );
      // What may be missing is no error.
      assert.deepEqual(
        await run(
          main(
            "  integer, pointer :: n => null()\n  call show(n)",
            "  subroutine show(i)\n    integer, optional, intent(in) :: i\n    print *, present(i)\n  end subroutine show",
          ),
        ),
        ok(" F\n"),
      );
    },
  ],
  [
    "a recursion without end, a division by zero and too much memory are said in words",
    async () => {
      await fails(
        main(
          "  print *, f(1)",
          "  recursive integer function f(n) result(r)\n    integer, intent(in) :: n\n    r = f(n + 1) + 1\n  end function f",
        ),
        "",
        /^The stack is full/,
      );
      await fails(
        main("  integer :: a = 1, b = 0\n  print *, a / b"),
        "",
        /\(main\.f90:4\): a division of integers by zero\n$/,
        [4],
      );
      await fails(
        main(
          "  real(8), allocatable :: a(:, :)\n  integer :: n = 24000, st\n  allocate (a(n, n), stat=st)\n  print *, st /= 0, allocated(a)\n  allocate (a(n, n))",
        ),
        " T F\n",
        /memory/i,
        [7],
      );
      await fails(
        main(
          "  integer :: n = 24000\n  call local(n)",
          "  subroutine local(n)\n    integer, intent(in) :: n\n    real(8) :: a(n, n)\n    a(1, 1) = 1\n    print *, a(1, 1)\n  end subroutine local",
        ),
        "",
        /memory/i,
      );
    },
  ],
  [
    "the C library and Flang agree on every call, and on the sizes of a 32-bit machine",
    async () => {
      const text = main(
        '  use, intrinsic :: iso_c_binding\n  interface\n    function strlen(s) bind(c)\n      import\n      character(kind=c_char), intent(in) :: s(*)\n      integer(c_size_t) :: strlen\n    end function\n  end interface\n  integer :: n\n  real :: x(100)\n  character(8) :: s\n  call random_seed(size=n)\n  call random_number(x)\n  open (unit=9, status="scratch")\n  write (9, *) 7\n  rewind 9\n  read (9, *) n\n  call date_and_time(date=s)\n  print *, all(x >= 0 .and. x < 1), ishftc(5, 2, 4), n, len_trim(s), strlen("four" // c_null_char), c_size_t, nint(3e9, 8)',
      ).replace(
        "  implicit none\n  use, intrinsic :: iso_c_binding\n",
        "  use, intrinsic :: iso_c_binding\n  implicit none\n",
      );
      assert.deepEqual(await run(text), ok(" T 5 7 8 4 4 3000000000\n"));
      await fails(
        main('  call execute_command_line("ls")'),
        "",
        /main\.f90:3:\d+: error: a program in a page cannot run commands of a system/,
        [3],
      );
    },
  ],
  [
    "numbers of 128 bits have the digits they should",
    async () => {
      const text = main(
        "  integer, parameter :: q = selected_real_kind(33)\n  integer(16) :: n = 2_16**100\n  real(q) :: x = 2\n  print *, sqrt(x)\n  print *, exp(x / 2)\n  print *, erf(1.0_q)\n  print *, n",
      );
      const { status, out, err } = await run(text);
      assert.equal(status, "ok", err);
      assert.match(
        out,
        /^ 1\.41421356237309504880168872420969\d*\n 2\.71828182845904523536028747135266\d*\n 0?\.84270079294971486934122063508260\d*\n 1267650600228229401496703205376\n$/,
      );
    },
  ],
  [
    "an internal procedure that is passed on sees its host's variables, also of an earlier call",
    async () => {
      // Knuth's: https://en.wikipedia.org/wiki/Man_or_boy_test
      const text = `module m\n  abstract interface\n    integer function f()\n    end function f\n  end interface\ncontains\n  recursive integer function a(k0, x1, x2, x3, x4, x5) result(r)\n    integer, intent(in) :: k0\n    procedure(f) :: x1, x2, x3, x4, x5\n    integer :: k\n    k = k0\n    if (k <= 0) then\n      r = x4() + x5()\n    else\n      r = b()\n    end if\n  contains\n    recursive integer function b() result(r)\n      k = k - 1\n      r = a(k, b, x1, x2, x3, x4)\n    end function b\n  end function a\n  integer function one()\n    one = 1\n  end function one\n  integer function minus()\n    minus = -1\n  end function minus\n  integer function zero()\n    zero = 0\n  end function zero\nend module m\nprogram p\n  use m\n  implicit none\n  integer :: i\n  print "(*(i0, 1x))", (a(i, one, minus, minus, one, zero), i = 0, 5)\nend program p\n`;
      assert.deepEqual(await run(text), ok("1 0 -2 0 1 0\n"));
      // More at a time than there are places for says so.
      await fails(
        `module m\ncontains\n  recursive subroutine down(n)\n    integer, intent(in) :: n\n    call meet(n, own)\n  contains\n    subroutine own()\n      print *, n\n    end subroutine own\n  end subroutine down\n  recursive subroutine meet(n, g)\n    integer, intent(in) :: n\n    external :: g\n    if (n > 0) call down(n - 1)\n  end subroutine meet\nend module m\nprogram p\n  use m\n  call down(15)\n  call down(15)\n  print *, "fits"\n  call down(16)\nend program p\n`,
        " fits\n",
        /too many calls at a time pass on the same internal procedure/,
      );
    },
  ],
  [
    "what Flang has not got is said, with its place",
    async () => {
      await fails(
        `module m\n  type :: matrix(n)\n    integer, len :: n\n    real :: a(n, n)\n  end type matrix\nend module m\nprogram p\n  use m\n  type(matrix(3)) :: a\n  a%a = 1\n  print *, sum(a%a)\nend program p\n`,
        "",
        /error: Flang cannot compile this yet: parameterized derived types/,
      );
      await fails(
        main("  integer :: n[*]\n  n = this_image()\n  sync all\n  print *, n"),
        "",
        /error: Flang cannot compile this yet: coarrays/,
      );
      await fails(main("  real(10) :: x = 1\n  print *, x"), "", /REAL\(KIND=10\) is not/, [3]);
    },
  ],
  [
    "a text with an error, without a main program or with a name that nothing defines does not run",
    async () => {
      await fails(main('  integer :: n\n  n = "one"'), "", /main\.f90:4:3: error: /, [4]);
      await fails("module m\nend module m\n", "", /no main program/);
      await fails(
        main("  external :: nowhere\n  call nowhere(1)"),
        "",
        /main\.f90:4:\d+: error: the program uses `nowhere`, and nothing here defines it/,
        [4],
      );
    },
  ],
  [
    "hidden lines are named as such, and the reader's lines count from 1",
    async () => {
      const setup =
        "module hidden\n  implicit none\n  integer :: a(2)\ncontains\n  subroutine put(i)\n    integer, intent(in) :: i\n    a(i) = i\n  end subroutine put\nend module hidden";
      const before = setup.split("\n").length;
      const code = "program p\n  use hidden\n  implicit none\n  call put(1)\n";
      const put = `${code}  call put(3)\nend program p\n`;
      await fails(put, "", /\(hidden lines:7\): index 3/, [7], { setup });
      const outer = `${code}  a(count(a > -9) + 1) = 1\nend program p\n`;
      await fails(outer, "", /\(main\.f90:5\): index 3/, [before + 5], { setup });
      const wrong = `${code}  a = "x"\nend program p\n`;
      await fails(wrong, "", /^main\.f90:5:/, [before + 5], { setup });
    },
  ],
  [
    "programs that run at once are each on their own, and so is one after another that failed",
    async () => {
      const text = main(
        '  integer :: n, st\n  character(9) :: a\n  integer, save :: seen = 0\n  read (*, *) n\n  call get_command_argument(1, a)\n  open (unit=7, file="f", status="new", iostat=st)\n  seen = seen + 1\n  print *, n, trim(a), seen, st\n  if (n == 2) error stop 5\n  if (n == 3) call down()',
        "  recursive subroutine down()\n    call down()\n  end subroutine down",
      );
      const all = await Promise.all(
        [1, 2, 3, 4].map((n) => run(text, { stdin: `${n}\n`, argv: [`arg${n}`] })),
      );
      assert.deepEqual(
        all.map(({ status, out }) => [status, out]),
        [1, 2, 3, 4].map((n) => [n === 1 || n === 4 ? "ok" : "error", ` ${n} arg${n} 1 0\n`]),
      );
    },
  ],
  [
    "Stop ends a program without end, and the next one runs",
    async () => {
      const stop = new AbortController();
      const endless = main('  integer :: i = 0\n  print *, "goes"\n  do\n    i = i + 1\n  end do');
      const options = { signal: stop.signal, onItems: () => stop.abort() };
      await assert.rejects(produce("run", endless, {}, options), { name: "AbortError" });
      assert.deepEqual(await run(main("  print *, 1")), ok(" 1\n"));
    },
  ],
  [
    "the module of one program is not there for the next",
    async () => {
      const user = "program p\n  use other\n  print *, 1\nend program p\n";
      assert.equal((await run(`module other\nend module other\n${user}`)).status, "ok");
      await fails(user, "", /other\.mod/, [2]);
    },
  ],
  [
    "the syntax tree, Flang's IR, LLVM's and the WebAssembly show the program without the checks",
    async () => {
      const text = main("  integer :: a(3), n\n  n = 2\n  a = 0\n  print *, a(n) * 21");
      const outputs = ["tree", "hlfir", "llvm-ir", "wasm"];
      const [tree, ...codes] = await Promise.all(outputs.map((id) => produce(id, text)));
      assert.match(JSON.stringify(tree?.items), /"label":"Program(?:Unit)?[^"]*".*Multiply/);
      const [hlfir = "", ir = "", wasm = ""] = codes.map((made) => {
        assert.equal(made.status, "ok");
        return (made.items[0]?.data as { text: string } | undefined)?.text;
      });
      assert.match(hlfir, /hlfir\.designate %/);
      assert.match(ir, /^define .*@_QQmain/m);
      assert.match(wasm, /^_QQmain:/m);
      for (const code of [hlfir, ir, wasm]) assert.doesNotMatch(code, /playground/);
      const wrong = shown(await produce("wasm", main("  n = 1")));
      assert.deepEqual([wrong.status, wrong.lines], ["error", [3]]);
    },
  ],
  [
    "the editor: messages, hover, definition, uses, components",
    async () => {
      const text = `module m\n  type :: point\n    real :: x, y\n  end type point\nend module m\nprogram p\n  use m\n  implicit none\n  type(point) :: here\n  here%x = 1\n  print *, here%x, sqrt(2.0)\nend program p\n`;
      const uri = pkg.open(text, { uri: "playground:///check/editor.f90" });
      assert.deepEqual(await pkg.diagnostics(uri), []);
      const ask = (method: string, line: number, character: number) =>
        pkg.request(method, { textDocument: { uri }, position: { line, character } });
      const hover = async (line: number, character: number) =>
        JSON.stringify(await ask("textDocument/hover", line, character));
      assert.match(await hover(9, 4), /type\(point\) :: here/);
      assert.match(await hover(9, 7), /real :: x/);
      assert.match(await hover(10, 20), /sqrt\(x\)/);
      const range = (line: number, from: number, to: number) => ({
        start: { line, character: from },
        end: { line, character: to },
      });
      const defined = (line: number, from: number, to: number) => ({
        uri,
        range: range(line, from, to),
      });
      assert.deepEqual(await ask("textDocument/definition", 9, 4), defined(8, 17, 21));
      assert.deepEqual(await ask("textDocument/definition", 9, 7), defined(2, 12, 13));
      const lines = (found: unknown) =>
        (found as { range: { start: { line: number } } }[]).map((f) => f.range.start.line).sort();
      assert.deepEqual(lines(await ask("textDocument/documentHighlight", 9, 4)), [10, 8, 9]);
      const labels = (await ask("textDocument/completion", 9, 7)) as unknown;
      const items = (Array.isArray(labels) ? labels : (labels as { items: unknown[] }).items) as {
        label: string;
      }[];
      assert.deepEqual(items.map((i) => i.label).sort(), ["x", "y"]);
    },
  ],
  [
    "the editor in a text with errors: each of them, and the names all the same",
    async () => {
      const misspelt = pkg.open(main("  integer :: i\n  i = 1\n  pirnt *, i"), {
        uri: "playground:///check/misspelt.f90",
      });
      const typo = await pkg.diagnostics(misspelt);
      assert.equal(typo.length, 1, JSON.stringify(typo));
      assert.match(typo[0]?.message ?? "", /^expected .*, .* or /);
      const uri = pkg.open(
        main('  integer :: total, n\n  total = "one"\n  n = 1\n  print *, total, tot'),
        { uri: "playground:///check/faulty.f90" },
      );
      const lines = (await pkg.diagnostics(uri)).map((d) => d.range.start.line);
      assert.deepEqual(lines, [3, 5]);
      const hover = (line: number, character: number) =>
        pkg.request("textDocument/hover", {
          textDocument: { uri },
          position: { line, character },
        });
      assert.match(JSON.stringify(await hover(4, 2)), /integer :: n/);
      assert.match(JSON.stringify(await hover(5, 12)), /integer :: total/);
    },
  ],
  [
    "the editor says too what Flang has not got",
    async () => {
      const uri = pkg.open(main("  integer :: n[*]\n  n = 1"), {
        uri: "playground:///check/images.f90",
      });
      const [first] = await pkg.diagnostics(uri);
      assert.match(String(first?.message), /^Flang cannot compile this yet: coarrays/);
    },
  ],
];

let failed = 0;
for (const [name, check] of checks)
  try {
    await check();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error instanceof Error ? error.message : error}`);
  }
await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
