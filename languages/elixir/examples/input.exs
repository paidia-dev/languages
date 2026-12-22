# The arguments, and the lines of the input.
for name <- System.argv() do
  IO.puts("Hello, #{name}!")
end

IO.stream()
|> Stream.map(&String.trim_trailing/1)
|> Enum.with_index(1)
|> Enum.each(fn {line, n} -> IO.puts("#{n} #{line}") end)
