defmodule Shape do
  defstruct [:kind, :size]

  def area(%Shape{kind: :square, size: side}), do: side * side
  def area(%Shape{kind: :circle, size: radius}), do: Float.round(3.14159 * radius ** 2, 2)

  defimpl String.Chars do
    def to_string(shape), do: "a #{shape.kind} of size #{shape.size}"
  end
end

defmodule Main do
  def run do
    for shape <- [%Shape{kind: :square, size: 3}, %Shape{kind: :circle, size: 2}] do
      IO.puts("#{shape} has area #{Shape.area(shape)}")
    end
  end
end

Main.run()
