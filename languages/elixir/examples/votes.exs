# 21 friends vote on a drink for
# the party. Three fair ways to
# count the same votes: three
# winners.
ballots = [
  {8, ~w(tea cocoa coffee)},
  {7, ~w(coffee cocoa tea)},
  {6, ~w(cocoa coffee tea)}
]

defmodule Vote do
  # The drinks by their votes, the most first. Every ballot
  # counts for the one of them that it likes best.
  def order(ballots, drinks) do
    best = fn likes -> Enum.find(likes, &(&1 in drinks)) end
    votes = for {n, likes} <- ballots, _ <- 1..n, do: best.(likes)
    Enum.sort_by(drinks, &Enum.count(votes, fn v -> v == &1 end), :desc)
  end

  def most(ballots, drinks), do: ballots |> order(drinks) |> hd()

  # The last one goes out, until one is left.
  def runoff(_, [winner]), do: winner

  def runoff(ballots, drinks) do
    runoff(ballots, ballots |> order(drinks) |> Enum.drop(-1))
  end

  # Who beats each of the others, one against one?
  def duels(ballots, drinks) do
    Enum.find(drinks, fn a ->
      Enum.all?(drinks -- [a], fn b -> most(ballots, [a, b]) == a end)
    end)
  end
end

drinks = ~w(tea coffee cocoa)
IO.puts("Most first choices:  #{Vote.most(ballots, drinks)}")
IO.puts("The last goes out:   #{Vote.runoff(ballots, drinks)}")
IO.puts("One against one:     #{Vote.duels(ballots, drinks)}")
