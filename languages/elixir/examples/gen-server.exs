# An auction. Every bidder is a process with a limit in its state. Nobody
# can look into it: the auctioneer has to ask, and gets an answer.
defmodule Bidder do
  use GenServer

  def start(name, limit), do: GenServer.start_link(__MODULE__, limit, name: name)
  def ask(name, price), do: GenServer.call(name, {:do_you_pay, price})

  @impl true
  def init(limit), do: {:ok, {limit, :calm}}

  @impl true
  def handle_call({:do_you_pay, price}, _from, {limit, mood}) do
    cond do
      price <= limit -> {:reply, true, {limit, mood}}
      # Once, in the heat of it, everybody goes a little further.
      mood == :calm -> {:reply, true, {limit + 20, :excited}}
      true -> {:reply, false, {limit, mood}}
    end
  end
end

defmodule Auctioneer do
  def sell([], _price), do: IO.puts("Nobody wants it any more.")
  def sell([last], price), do: IO.puts("Sold to #{last} for #{price - 10}.")

  def sell(bidders, price) do
    staying = Enum.filter(bidders, &Bidder.ask(&1, price))
    IO.puts("#{String.pad_leading("#{price}", 3)}? #{Enum.map_join(staying, " ", &"#{&1}!")}")
    sell(staying, price + 10)
  end
end

limits = [Ada: 90, Ben: 60, Cleo: 80, Dan: 30]
for {name, limit} <- limits, do: {:ok, _pid} = Bidder.start(name, limit)
Auctioneer.sell(Keyword.keys(limits), 50)
