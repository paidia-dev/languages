/**
 * Checks that the reader's input reaches an Elixir program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `IO.gets` and `IO.stream`, the second as
 * `System.argv()`; that a run leaves nothing to the next; and that two at once do not mix. Run by
 * the `elixir-input` check:
 *
 *   node languages/elixir/input.check.ts <package-dir>
 */
import { checkHidden, checkInput, checkTogether } from "../erlang/input-cases.check.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

await checkInput(dir, 1, [
  {
    name: "a line of stdin and the arguments reach the program",
    text: 'IO.write(IO.gets(""))\nIO.inspect(System.argv())\n',
    stdin: "Zoë\n",
    argv: ["two words", "x"],
    prints: 'Zoë\n["two words", "x"]\n',
  },
  {
    name: "IO.stream gives the lines that IO.gets left, then IO.gets the end",
    text: 'IO.gets("")\nIO.stream() |> Enum.map(&String.trim/1) |> IO.inspect()\nIO.inspect(IO.gets(""))\n',
    stdin: "one\ntwo\nthree",
    prints: '["two", "three"]\n:eof\n',
  },
  {
    name: "with no input the program sees an empty stdin and no arguments",
    text: 'IO.inspect({IO.gets("> "), System.argv()})\n',
    prints: "> {:eof, []}\n",
  },
  {
    name: "a run with a module, a name and ExUnit's tests",
    text: `defmodule Left do
  use Agent
  def start, do: Agent.start_link(fn -> 1 end, name: Left)
end

{:ok, _} = Left.start()
ExUnit.start(autorun: false)
IO.inspect({Agent.get(Left, & &1), Code.loaded?(Left)})
`,
    prints: "{1, true}\n",
  },
  {
    name: "the next run sees nothing of the last one's modules or processes",
    text: "IO.inspect({Process.whereis(Left), Code.loaded?(Left), Application.get_env(:ex_unit, :autorun)})\n",
    prints: "{nil, false, true}\n",
  },
]);

await checkHidden(dir, 1, [
  {
    name: "an exception after hidden lines, whose variables and imports the program has",
    text: `import String, only: [upcase: 1]; name = "zoë"
defmodule Help do def share(n), do: div(10, n) end
IO.puts(upcase(name))
IO.puts(__ENV__.line)
Help.share(0)
`,
    says: ["ZOË\n2\n", "** (ArithmeticError)", "hidden.exs:2: Help.share/1", "main.exs:3: (file)"],
    places: [[4, "** (ArithmeticError) bad argument in arithmetic expression"]],
  },
  {
    name: "an error of the compiler's after hidden lines",
    text: "import String\nx = 1\nIO.puts(x)\nIO.puts(y)\n",
    says: ["main.exs:2:9", 'undefined variable "y"'],
    places: [[3, 'undefined variable "y"']],
  },
]);

await checkTogether(dir, 1, {
  waits: (first, ms, last) =>
    [
      `Process.register(self(), :same)\nIO.puts("${first}")`,
      `Process.sleep(${ms})\ntrue = Process.whereis(:same) == self()\nIO.puts("${last}")`,
      "",
    ].join("\n"),
  forever: 'Process.register(self(), :same)\nIO.puts("ready")\nProcess.sleep(:infinity)\n',
});
