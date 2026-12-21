# An infinite sequence, computed as far as it is asked for.
fibonacci = Enumerator.produce([0, 1]) { |a, b| [b, a + b] }.lazy.map(&:first)

p fibonacci.first(10)
p fibonacci.select(&:even?).reject(&:zero?).first(5)

# A fiber runs until it yields and goes on when it is resumed.
countdown = Fiber.new do
  3.downto(1) { |n| Fiber.yield n }
  "lift-off"
end
4.times { puts countdown.resume }
