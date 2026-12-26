# SPDX-License-Identifier: MIT OR Apache-2.0

# Tells the worker how each of a page's tests ends (`tests` in playground_elixir.ex): a formatter of
# ExUnit's, which writes lines to stderr as `Report` of languages/checks.ts reads them, each after a mark that
# the program does not know.
defmodule :playground_ex_unit do
  @moduledoc false
  use GenServer

  @impl true
  def init(options), do: {:ok, %{mark: options[:playground_mark], test: nil}}

  @impl true
  def handle_cast({:test_started, test}, state), do: {:noreply, started(test, state)}

  def handle_cast({:test_finished, test}, %{mark: mark} = state) do
    # Where `setup_all` fails, no test of the module starts.
    if state.test != {test.module, test.name}, do: started(test, state)

    case test.state do
      nil -> say(mark, "ok")
      {:failed, failures} -> failed(mark, test, failures)
      {:invalid, %{state: {:failed, failures}}} -> failed(mark, test, failures)
      {:skipped, "due to skip tag"} -> say(mark, "skip")
      # With a reason of its own, or left out by a filter.
      {_, reason} -> say(mark, "skip", reason)
    end

    {:noreply, %{state | test: nil}}
  end

  def handle_cast(_, state), do: {:noreply, state}

  def say(mark, event, text \\ "") do
    line = text |> String.replace("\\", "\\\\") |> String.replace("\n", "\\n")
    IO.write(:stderr, [mark, event, " ", line, "\n"])
  end

  # `test "adds"` in `describe "total/1"` is named `test total/1 adds`.
  defp started(test, state) do
    name = String.replace_prefix(to_string(test.name), "#{test.tags.test_type} ", "")

    name =
      case test.tags.describe do
        nil -> name
        group -> group <> " › " <> String.replace_prefix(name, group <> " ", "")
      end

    say(state.mark, "begin", name)
    %{state | test: {test.module, test.name}}
  end

  defp failed(mark, test, failures) do
    for {_, reason, stack} <- failures, not is_struct(reason, ExUnit.AssertionError) do
      with {_, _, _, at} <- Enum.find(stack, fn {_, _, _, at} -> at[:file] == ~c"main.exs" end),
           do: say(mark, "at", to_string(at[:line]))
    end

    # ExUnit's own words, without the title, the test's place and the stack.
    text =
      ExUnit.Formatter.format_test_failure(test, failures, 1, :infinity, fn
        :diff_enabled?, _ -> false
        key, _ when key in [:test_info, :location_info, :stacktrace_info] -> ""
        _, text -> text
      end)

    message =
      text
      |> String.split("\n")
      |> Enum.reject(&(String.trim(&1) in ["", "stacktrace:"]))
      |> Enum.map_join("\n", &String.replace_prefix(&1, "     ", ""))

    say(mark, "failed", message)
  end
end
