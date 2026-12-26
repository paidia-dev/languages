/**
 * Checks that the reader's input reaches an Elixir program: the `run` output takes `stdin` and
 * `argv`, and the program reads the first with `IO.gets` and `IO.stream`, the second as
 * `System.argv()`; that a run leaves nothing to the next, though its modules take the places of
 * Elixir's own; that two at once do not mix; and that Elixir's formatter answers the editor. Run by
 * the `elixir-input` check:
 *
 *   node languages/elixir/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { type Case, checkHidden, checkInput, checkTogether } from "../erlang/input-cases.check.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

/** After it, Elixir's own modules must be there again. */
const next = (name: string): Case => ({
  name: `the next run after ${name}`,
  text: `
[1] = Map.values(Map.new(a: 1))
[2, 4] = Enum.map([1, 2], &(&1 * 2))
{1, "A", 1, 1} = {List.first([1]), String.upcase("a"), Access.get([a: 1], :a), Keyword.get([a: 1], :a)}
true = is_pid(Process.whereis(:init))
IO.inspect({"#{7}", String.Chars.impl_for(%{}), Code.ensure_loaded?(Shape), System.get_env("LEFT")})
`,
  prints: '{"7", nil, false, nil}\n',
});

/** Elixir's compiler calls some of them, so such a program fails, as it does elsewhere. */
const own = (module: string, status: Case["status"] = "ok"): Case[] => [
  {
    name: `a program's own ${module}`,
    text: `defmodule ${module} do\n  def mine, do: :mine\nend\n:io.format("~p~n", [${module}.mine()])\n`,
    prints: new RegExp(`redefining module ${module} [^]*^mine$`, "m"),
    status,
  },
  next(module),
];

await checkInput(dir, 1, [
  ...own("Map", "error"),
  ...own("List", "error"),
  ...own("Enum", "error"),
  ...own("String"),
  ...own("Process"),
  ...own("Access"),
  ...own("Keyword", "error"),
  {
    name: "a protocol for built-in types, and Elixir's own for two more",
    text: `defprotocol Shape do
  def area(x)
end
defimpl Shape, for: [List, Integer] do
  def area(_), do: 7
end
defimpl String.Chars, for: Map do
  def to_string(m), do: "map of #{map_size(m)}"
end
defimpl String.Chars, for: Integer do
  def to_string(_), do: "seven"
end
System.put_env("LEFT", "x")
IO.puts("#{%{a: 1}} #{Shape.area([]) + Shape.area(1)} #{7}")
`,
    prints: /map of seven seven seven\n$/,
  },
  next("implementations"),
  ...["a GenServer that ticks by its name", "the same again, which hears its own ticks alone"].map(
    (name): Case => ({
      name,
      text: `defmodule Ticker do
  use GenServer
  def init(_), do: {:ok, tick(0)}
  def handle_info(:tick, n), do: {:noreply, tick(n + 1)}
  def handle_call(:count, _, n), do: {:reply, n, n}
  defp tick(n) do
    Process.send_after(__MODULE__, :tick, 400)
    n
  end
end
began = System.monotonic_time(:millisecond)
{:ok, _} = GenServer.start_link(Ticker, nil, name: Ticker)
Process.sleep(1000)
ticks = GenServer.call(Ticker, :count)
IO.inspect(ticks in 1..div(System.monotonic_time(:millisecond) - began, 400))
`,
      prints: "true\n",
    }),
  ),
  {
    name: "a run leaves a setting of no application here, and a file in the home folder",
    text: `Application.put_env(:my_app, :greeting, "left")
File.write!(Path.expand("~/notes.txt"), "left")
IO.puts(File.read!(Path.expand("~/notes.txt")))
`,
    prints: "left\n",
  },
  {
    name: "neither reaches the next run",
    text: `IO.inspect({Application.get_env(:my_app, :greeting), File.read(Path.expand("~/notes.txt"))})\n`,
    prints: "{nil, {:error, :enoent}}\n",
  },
  {
    name: "the compiler's message at its place has no colours, which it has for a terminal",
    text: 'defmodule A do\n  def a, do: Integer.to_string("a")\nend\n',
    prints: /incompatible types/,
    says: /^incompatible types [ -~\s]*binary\(\)[ -~\s]*$/,
  },
  {
    name: "System.stop ends the program with its status",
    text: 'IO.puts("last")\nSystem.stop(3)\n',
    prints: "last\nThe program ended with exit status 3.\n",
    status: "error",
  },
  {
    name: "a function in an error is named by the program's file",
    text: "f = fn x -> x end\nf.(1, 2)\n",
    prints: /BadArityError\) #Function<.* in file:main\.exs> with arity 1/,
    status: "error",
  },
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
    name: "100000 lines are read in a time that grows with them",
    text: "IO.write(Enum.count(IO.stream()))\n",
    stdin: Array.from({ length: 100_000 }, (_, i) => `${i}\n`).join(""),
    prints: "100000",
    withinMs: 6000,
  },
  {
    name: "a wrong call of the library is warned of, by the types its compiler inferred",
    text: "defmodule A do\n  def a, do: String.upcase(1)\nend\n",
    prints: /incompatible types given to String\.upcase\/1/,
    says: /^incompatible types given to String\.upcase\/1/,
  },
  {
    name: "with no input the program sees an empty stdin and no arguments",
    text: 'IO.inspect({IO.gets("> "), System.argv()})\n',
    prints: "> {:eof, []}\n",
  },
  {
    name: "without an input text the reader is asked for each line, to the end of the input",
    text: 'name = IO.gets("Name? ") |> String.trim()\nIO.inspect({name, Enum.to_list(IO.stream())})\n',
    answers: ["Zoë", "", "2"],
    prints: 'Name? {"Zoë", ["\\n", "2\\n"]}\n',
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
  busy: {
    prints: "Stream.iterate(0, &(&1 + 1)) |> Enum.each(&IO.puts/1)\n",
    computes: 'IO.puts("ready")\nStream.iterate(0, &(&1 + 1)) |> Stream.run()\n',
    "sorts long lists": `IO.puts("ready")
Stream.repeatedly(fn -> Enum.sort(Enum.map(1..300_000, &rem(&1 * 7919, 300_007))) end) |> Stream.run()
`,
    "starts processes": `IO.puts("ready")
Stream.repeatedly(fn -> spawn(fn -> Process.sleep(:infinity) end) end) |> Stream.run()
`,
  },
});

// The conformance kit asks for no formatting.
const pkg = await startPackage(dir);
const uri = pkg.open("defmodule A do\n  def f(x),do: x*2\nend\n");
const edits = (await pkg.request(
  "textDocument/formatting",
  { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } },
  { timeoutMs: 120_000 },
)) as { newText: string }[] | null;
const formatted = JSON.stringify(edits);
const good = formatted.includes("def f(x), do: x * 2");
console.log(good ? "ok   the formatter" : `FAIL the formatter: ${formatted}`);
await pkg.close();
if (!good) process.exitCode = 1;
