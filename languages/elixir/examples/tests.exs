# Your code: Check runs the exercise's tests on it. What a machine gives
# back, in as few coins as it can.
defmodule Change do
  def give(cents, coins \\ [200, 100, 50, 20, 10, 5, 2, 1])
  def give(0, _coins), do: []
  def give(cents, [coin | _] = coins) when coin <= cents, do: [coin | give(cents - coin, coins)]
  def give(cents, [_ | smaller]), do: give(cents, smaller)
end

IO.inspect(Change.give(385))
