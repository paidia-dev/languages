# SPDX-License-Identifier: MIT OR Apache-2.0

# Elixir's side of the package: Elixir's own compiler and formatter behind requests from the
# worker, received and answered by `playground` (languages/erlang/beam). The program is a
# script, as `elixir main.exs` runs one.
#
#   check    its syntax errors and the tokenizer's warnings: what is known without running
#            any of it (a module's body and its macros run as they are compiled)
#   quoted   its syntax tree, as Elixir shows quoted expressions
#   format   the text as `mix format` leaves it
#   run      compiles and runs it, and what it asked to run at the end (ExUnit's tests); with
#            `tests', those of the page in its place, which playground_ex_unit.ex reports
defmodule :playground_elixir do
  @moduledoc false

  # The file of the text a page puts before the reader's code.
  @hidden "hidden.exs"
  @tests "tests.exs"

  # As Elixir's command starts, with Logger in the place of the handler that `playground_host' has.
  def start do
    :logger.remove_handler(:playground)
    {:ok, _} = Application.ensure_all_started([:elixir, :logger, :ex_unit])
    # Elixir's modules too are read at their first use (popcorn/playground_host.erl).
    for {module, _} <- Code.compile_string("defmodule First do\n  def first(x), do: inspect(x)\nend\nFirst.first(1)") do
      :code.purge(module)
      :code.delete(module)
      :code.purge(module)
    end

    :ok
  end

  def answer(%{"do" => "check"} = request) do
    {_, found} = parse(request)
    %{diagnostics: found}
  end

  def answer(%{"do" => "quoted"} = request) do
    case parse(request) do
      {{:ok, quoted}, _} ->
        plain = Macro.prewalk(quoted, &Macro.update_meta(&1, fn _ -> [] end))
        %{status: :ok, text: inspect(plain, pretty: true, limit: :infinity, printable_limit: :infinity)}

      {{:error, error}, found} ->
        %{status: :compile, text: error, diagnostics: found}
    end
  end

  def answer(%{"do" => "format", "text" => text, "file" => file}) do
    %{status: :ok, text: IO.iodata_to_binary([Code.format_string!(text, file: file), ?\n])}
  rescue
    error in [SyntaxError, TokenMissingError, MismatchedDelimiterError] ->
      %{status: :compile, text: Exception.message(error)}
  end

  def answer(%{"do" => "run", "file" => file, "stdin" => stdin} = request) do
    # A message of the compiler's shows the lines it is about, which it reads from the file.
    File.write!(file, request["text"])
    File.write!(@hidden, request["hidden"] || "")
    System.argv(request["argv"])
    run = if request["tests"], do: &tests/1, else: &script/1
    ended = :playground.run(fn -> run.(request) end, String.to_charlist(stdin))
    library()

    case ended do
      {:returned, {:tests, found, said}} -> %{status: :error, tests: wrong(found, said)}
      {:returned, {result, found}} -> result(result, diagnostics(found, file), file)
      {:killed, pid, reason} -> failed({:EXIT, pid}, reason, [], [], file)
      {kind, reason, stack} -> failed(kind, reason, stack, [], file)
    end
  end

  # The program may have an `Enum' or a `List' of its own, where the answer needs Elixir's:
  # so not even a `for' is used here, which calls `Enum'.
  defp library do
    :lists.foreach(
      fn {module, path} ->
        with true <- is_list(path) and not :lists.prefix(~c"/lib/", path),
             file when is_list(file) <-
               :code.where_is_file(:erlang.atom_to_list(module) ++ ~c".beam") do
          :code.purge(module)
          :code.load_file(module)
        end
      end,
      :code.all_loaded()
    )
  end

  ## Reading

  defp parse(%{"text" => text, "file" => file}) do
    Code.with_diagnostics(fn ->
      try do
        {:ok, Code.string_to_quoted!(text, file: file, columns: true, emit_warnings: true)}
      rescue
        error in [SyntaxError, TokenMissingError, MismatchedDelimiterError] -> {:error, error}
      end
    end)
    |> case do
      {{:ok, quoted}, found} ->
        {{:ok, quoted}, diagnostics(found, file)}

      {{:error, error}, found} ->
        {{:error, Exception.message(error)}, [syntax(error) | diagnostics(found, file)]}
    end
  end

  defp syntax(error),
    do: %{line: error.line, column: error.column, severity: 1, message: error.description}

  ## Running

  defp script(%{"file" => file, "setup" => setup} = request) do
    :io.setopts([:binary])

    Code.with_diagnostics([log: true], fn ->
      ended(fn ->
        for %{"text" => t, "file" => f} <- setup, do: Code.compile_string(t, f)
        program(request, file)
      end)
      |> at_exit()
    end)
  after
    Logger.flush()
  end

  # The program without what it asked to run at its end, then the page's tests, by ExUnit.
  defp tests(%{"file" => file, "setup" => setup, "tests" => tests, "mark" => mark} = request) do
    {result, _} =
      program =
      Code.with_diagnostics(fn ->
        ended(fn ->
          for %{"text" => t, "file" => f} <- setup, do: Code.compile_string(t, f)
          program(request, file)
        end)
      end)

    with {:status, 0} <- result,
         {{:status, 0}, _} <- compiled(tests) do
      ExUnit.configure(
        formatters: [:playground_ex_unit],
        playground_mark: mark,
        # In the file's order. The page has the limit.
        seed: 0,
        max_cases: 1,
        timeout: :infinity
      )

      ExUnit.run()
      :playground_ex_unit.say(mark, "end")
      {{:status, 0}, []}
    else
      {{_, _, _} = failure, found} -> {:tests, found, failure}
      _ -> program
    end
  end

  defp compiled(tests) do
    # A message of the compiler's shows the lines it is about.
    File.write!(@tests, tests)
    Code.with_diagnostics(fn -> ended(fn -> Code.compile_string(tests, @tests) end) end)
  end

  # What is wrong with the page's tests, outside of any test, and on which line.
  defp wrong(found, {kind, reason, stack}) do
    errors = for %{severity: :error, message: m, position: p} <- found, do: {p, m}

    {place, message} =
      case {errors, reason} do
        {[first | _], _} ->
          first

        # Its `line' is that of the delimiter that is open.
        {_, %MismatchedDelimiterError{} = error} ->
          {error.end_line, error.description}

        {_, %struct{} = error} when struct in [SyntaxError, TokenMissingError] ->
          {error.line, error.description}

        _ ->
          calls = for {_, _, _, at} <- stack, at[:file] == String.to_charlist(@tests), do: at[:line]
          {List.first(calls), Exception.format_banner(kind, reason, stack)}
      end

    line = if is_tuple(place), do: elem(place, 0), else: place
    if line in [nil, 0], do: message, else: "line #{line}: #{message}"
  end

  # The text before the reader's code runs first, in a file of its own, so that each counts its
  # lines from its own start; the reader's goes on with its variables, imports and aliases.
  defp program(%{"hidden" => hidden, "text" => text}, file) do
    {_, binding, env} = eval(hidden, [], Code.env_for_eval(file: @hidden))
    eval(text, binding, %{env | file: file})
  end

  defp program(%{"text" => text}, file), do: Code.compile_string(text, file)

  defp eval(text, binding, env) do
    Code.string_to_quoted!(text, file: env.file, columns: true, emit_warnings: true)
    |> Code.eval_quoted_with_env(binding, env)
  end

  # How a script ends: 0, or the status it leaves by, or what it raises.
  defp ended(run) do
    run.()
    {:status, 0}
  catch
    :exit, {:shutdown, status} when is_integer(status) -> {:status, status}
    :exit, reason when reason in [:normal, :shutdown] -> {:status, 0}
    :exit, {:shutdown, _} -> {:status, 0}
    kind, reason -> {kind, reason, own(__STACKTRACE__)}
  end

  # What the script asked to run at its end, as Elixir's command runs it.
  defp at_exit(result) do
    case :elixir_config.get_and_put(:at_exit, []) do
      [] -> result
      hooks -> :lists.foldl(&hook/2, result, hooks) |> at_exit()
    end
  end

  defp hook(run, result) do
    status = if match?({:status, _}, result), do: elem(result, 1), else: 1
    case ended(fn -> run.(status) end) do
      {:status, 0} -> result
      other -> other
    end
  end

  # The calls of the script: without this module's, and with a line that was evaluated under the
  # name of compiled ones, as Elixir's command prints no others. Still in the script's run, which
  # may have an `Enum' of its own.
  defp own(stack) do
    for {m, f, a, at} <- :lists.takewhile(&(elem(&1, 0) != __MODULE__), stack), m != :erl_eval do
      {if(f == :__FILE__, do: :elixir_compiler_0, else: m), f, a, at}
    end
  end

  defp result({:status, 0}, found, _), do: %{status: :ok, diagnostics: found}

  defp result({:status, status}, found, _),
    do: %{status: :error, text: "The program ended with status #{status}.\n", diagnostics: found}

  defp result({kind, reason, stack}, found, file), do: failed(kind, reason, stack, found, file)

  # An exception, as Elixir's command prints it, and its place in the script: where the
  # compiler or the parser found it, else the first of its calls that is the script's.
  defp failed(kind, reason, stack, found, file) do
    place =
      case reason do
        %struct{} when struct in [SyntaxError, TokenMissingError, MismatchedDelimiterError] ->
          [syntax(reason)]

        %CompileError{} when found != [] ->
          []

        _ ->
          calls = for {_, _, _, at} <- stack, at[:file] == String.to_charlist(file), do: at[:line]
          message = Exception.format_banner(kind, reason, stack)
          for line <- Enum.take(calls, 1), do: %{line: line, column: 0, severity: 1, message: message}
      end

    text = IO.chardata_to_string(Kernel.CLI.format_error(kind, reason, stack))
    %{status: :error, text: String.trim_trailing(text) <> "\n", diagnostics: found ++ place}
  end

  ## Elixir's diagnostics

  defp diagnostics(found, file) do
    for %{message: message, position: position, severity: severity} = d <- found,
        d[:file] == nil or Path.basename(d.file) in [file, @hidden] do
      {line, column} = if is_tuple(position), do: position, else: {position, 0}

      %{
        line: line || 0,
        column: column || 0,
        hidden: d[:file] != nil and Path.basename(d.file) == @hidden,
        severity: if(severity == :error, do: 1, else: 2),
        # It has colours, for a terminal.
        message: Regex.replace(~r/\e\[[\d;]*m/, IO.chardata_to_string(message), "")
      }
    end
  end
end
