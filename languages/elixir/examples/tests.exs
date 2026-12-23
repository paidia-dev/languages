# Your code: Check runs the exercise's tests on it.
defmodule Total do
  def total([]), do: 0
  def total([first | rest]), do: first + total(rest)
end

IO.puts(Total.total([1, 2, 3]))
