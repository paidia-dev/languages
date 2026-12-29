# The minutes since midnight. "noon" has no hour and no minute, so no
# clause of `minutes/1` takes it, and Elixir shows what came.
defmodule Clock do
  def read(text), do: text |> String.split(":") |> minutes()

  defp minutes([hour, minute]), do: 60 * String.to_integer(hour) + String.to_integer(minute)
end

IO.puts(Clock.read("7:30"))
IO.puts(Clock.read("noon"))
