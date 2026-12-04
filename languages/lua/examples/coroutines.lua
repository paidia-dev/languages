-- A generator: a coroutine that yields the Fibonacci numbers.
local function fibonacci()
  return coroutine.wrap(function()
    local a, b = 0, 1
    while true do
      coroutine.yield(a)
      a, b = b, a + b
    end
  end)
end

local next_fib = fibonacci()
for i = 1, 10 do
  io.write(next_fib(), i < 10 and ", " or "\n")
end
