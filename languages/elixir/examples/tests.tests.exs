defmodule TotalTest do
  use ExUnit.Case

  test "adds the numbers" do
    assert Total.total([1, 2, 3]) == 6
  end

  test "the order does not matter" do
    assert Total.total([3, 1, 2]) == Total.total([1, 2, 3])
  end

  test "the sum of nothing is zero" do
    assert Total.total([]) == 0
  end
end
