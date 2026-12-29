# Who gives a present to whom? The input has the names, a line each. Nobody draws
# themselves, and the first argument, a year, changes who draws whom.
year = System.argv() |> List.first("2026") |> String.to_integer()
:rand.seed(:exsss, year)

names = IO.stream() |> Enum.map(&String.trim/1) |> Enum.shuffle()

# They stand in a circle, and each gives to the next one.
[first | rest] = names

for {from, to} <- Enum.zip(names, rest ++ [first]) do
  IO.puts("#{String.pad_trailing(from, 6)} → #{to}")
end
