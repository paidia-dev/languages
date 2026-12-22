ExUnit.start(seed: 0)

defmodule Roman do
  @digits [{10, "X"}, {9, "IX"}, {5, "V"}, {4, "IV"}, {1, "I"}]

  def encode(0), do: ""

  def encode(n) when n > 0 do
    {value, digit} = Enum.find(@digits, fn {value, _} -> value <= n end)
    digit <> encode(n - value)
  end
end

defmodule RomanTest do
  use ExUnit.Case

  test "adds the digits from the largest" do
    assert Roman.encode(27) == "XXVII"
  end

  test "subtracts before a larger digit" do
    assert Roman.encode(14) == "XIV"
  end

  test "has no zero" do
    assert Roman.encode(0) == ""
  end
end
