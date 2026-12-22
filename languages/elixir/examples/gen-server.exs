defmodule Stack do
  use GenServer

  def start_link(items), do: GenServer.start_link(__MODULE__, items, name: __MODULE__)
  def push(item), do: GenServer.cast(__MODULE__, {:push, item})
  def pop, do: GenServer.call(__MODULE__, :pop)

  @impl true
  def init(items), do: {:ok, items}

  @impl true
  def handle_cast({:push, item}, items), do: {:noreply, [item | items]}

  @impl true
  def handle_call(:pop, _from, []), do: {:reply, :empty, []}
  def handle_call(:pop, _from, [item | rest]), do: {:reply, item, rest}
end

{:ok, _pid} = Stack.start_link([:hello])
Stack.push(:world)
IO.inspect([Stack.pop(), Stack.pop(), Stack.pop()])

# Tasks are processes of their own, too.
1..4
|> Task.async_stream(fn n -> n * n end)
|> Enum.map(fn {:ok, square} -> square end)
|> IO.inspect(label: "squares")
