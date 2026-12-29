defmodule ChangeTest do
  use ExUnit.Case

  test "the largest coins come first" do
    assert Change.give(85) == [50, 20, 10, 5]
  end

  test "a coin may come more than once" do
    assert Change.give(440) == [200, 200, 20, 20]
  end

  test "no money is no coins" do
    assert Change.give(0) == []
  end
end
