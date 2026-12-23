# Your code: Check runs the exercise's tests on it.
def total(numbers)
  numbers.reduce(0) { |sum, number| sum + number }
end

puts total([1, 2, 3])
