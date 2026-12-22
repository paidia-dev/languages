defmodule Area do
  def area({:circle, r}), do: 3.14159 * r * r
  def area({:rectangle, w, h}), do: w * h
end

IO.puts(Area.area({:circle, 2}))
IO.puts(Area.area({:triangle, 3, 4, 5}))
