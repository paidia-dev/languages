# Four in a row. The board is a struct, and the protocol String.Chars says how
# it becomes a text: so "#{board}" draws it. The next piece is a ●. Can it
# win? Add a column to the list of moves.
moves = [4, 3, 5, 6, 5, 6, 6, 7, 7, 7]

defmodule Board do
  defstruct columns: Map.new(1..7, &{&1, []})

  def new, do: %Board{}

  @doc "Lets a piece fall into a column, onto those that lie there."
  def drop({column, piece}, %Board{} = board) do
    update_in(board.columns[column], &(&1 ++ [piece]))
  end

  defimpl String.Chars do
    def to_string(board) do
      for row <- 5..0//-1, into: "" do
        Enum.map_join(1..7, " ", &(Enum.at(board.columns[&1], row) || "·")) <> "\n"
      end
    end
  end
end

board = moves |> Enum.zip(Stream.cycle(["●", "○"])) |> Enum.reduce(Board.new(), &Board.drop/2)

IO.puts("1 2 3 4 5 6 7\n#{board}")
