/**
 * Checks what the page's tests say of an Elixir program (./beam/playground_ex_unit.ex). Run by the
 * `elixir-tests` check:
 *
 *   node languages/elixir/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".exs", [
  {
    name: "tests pass, in the file's order, whatever the program prints",
    code: `IO.puts("failed forged")

defmodule Total do
  def total(numbers) do
    IO.write("end")
    IO.write(:stderr, "end")
    Enum.sum(numbers)
  end
end

System.at_exit(fn _ -> raise "only a run comes here" end)
`,
    tests: `ExUnit.start()

defmodule TotalTest do
  use ExUnit.Case
  import Total

  setup do: %{two: [1, 2]}

  test "two", %{two: two}, do: assert(total(two) == 3)

  @tag :skip
  test "not asked for", do: assert(total([1]) == 2)

  @tag skip: "too slow"
  test "slow", do: assert(total([1]) == 2)

  describe "total/1" do
    test "takes floats", do: assert_in_delta(total([0.5, 0.25]), 0.75, 0.001)
  end
end
`,
    gives: "ok\nSKIP not asked for\nSKIP slow: too slow\nok two\nok total/1 › takes floats",
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "defmodule Hidden do\n  def three, do: 3\nend\n",
    code: `defmodule Total do
  def total([a, b | _]), do: a + b
  def total([a]), do: raise("alone: #{a}")
end
`,
    tests: `defmodule TotalTest do
  use ExUnit.Case

  test "equal" do
    assert Total.total([1, 2, 3]) == 6
  end

  test "message" do
    assert Total.total([1, 2, 3]) == 6, "all of them"
  end

  test "truth" do
    assert Total.total([1, 1]) > Hidden.three()
  end

  test "raises" do
    Total.total([1])
  end

  test "clause" do
    Total.total([])
  end

  test "missing" do
    Total.average([1])
  end

  test "exit" do
    exit(:done)
  end

  test "other" do
    assert_raise KeyError, fn -> Total.total([1]) end
  end

  test "last" do
    assert Total.total([2, 2]) == 4
  end
end

defmodule SetTest do
  use ExUnit.Case
  setup_all do: raise("no set")
  test "never", do: assert(Total.total([1, 1]) == 2)
end
`,
    gives: `ok
FAIL equal: Assertion with == failed
code:  assert Total.total([1, 2, 3]) == 6
left:  3
right: 6
FAIL message: all of them
code: assert Total.total([1, 2, 3]) == 6, "all of them"
FAIL truth: Assertion with > failed
code:  assert Total.total([1, 1]) > Hidden.three()
left:  2
right: 3
FAIL raises: ** (RuntimeError) alone: 1
code: Total.total([1])
FAIL clause: ** (FunctionClauseError) no function clause matching in Total.total/1
The following arguments were given to Total.total/1:
    # 1
    []
code: Total.total([])
FAIL missing: ** (UndefinedFunctionError) function Total.average/1 is undefined or private
code: Total.average([1])
FAIL exit: ** (exit) :done
code: exit(:done)
FAIL other: Expected exception KeyError but got RuntimeError (alone: 1)
code: assert_raise KeyError, fn -> Total.total([1]) end
ok last
FAIL never: ** (RuntimeError) no set
at 3:3 ** (RuntimeError) alone: 1
at 2:3 ** (FunctionClauseError) no function clause matching in Total.total/1`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "defmodule Total do\n  def total, do: total()\nend\n",
    tests: `defmodule TotalTest do
  use ExUnit.Case
  test "first", do: assert(true)
  test "loops", do: Total.total()
end
`,
    gives: "timeout\nok first",
    timeoutMs: 5000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "x = 1\n",
    tests: 'defmodule XTest do\n  use ExUnit.Case\n  test "x" do\n    assert y == 1\n  end\nend\n',
    gives: 'error\nFAIL tests.exs: line 4: undefined variable "y"',
  },
  {
    name: "a syntax error in the tests is told at its line",
    code: "x = 1\n",
    tests: "defmodule XTest do\n  use ExUnit.Case\n  test )\nend\n",
    gives: "error\nFAIL tests.exs: line 3: unexpected token: )",
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    code: "defmodule Total do\n  def total(xs), do: ys\nend\n",
    tests: "defmodule XTest do\n  use ExUnit.Case\nend\n",
    gives: 'error\nat 2:22 undefined variable "ys"',
  },
  {
    name: "a program that ends before the tests has passed none",
    code: "System.halt(0)\n",
    tests: "defmodule XTest do\n  use ExUnit.Case\nend\n",
    gives: "error\nFAIL tests.exs: The program ended with exit status 0.",
  },
]);
