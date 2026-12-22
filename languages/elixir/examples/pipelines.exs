text = """
the quick brown fox jumps over the lazy dog
the dog sleeps and the fox runs
"""

text
|> String.split()
|> Enum.frequencies()
|> Enum.sort_by(fn {word, count} -> {-count, word} end)
|> Enum.take(3)
|> Enum.each(fn {word, count} -> IO.puts("#{String.pad_trailing(word, 6)} #{count}") end)

for x <- 1..20, y <- x..20, z <- y..20, x * x + y * y == z * z do
  {x, y, z}
end
|> IO.inspect(label: "Pythagorean triples")
