# An exception nobody rescues ends the program with its place and a hint.
def average(numbers)
  numbers.summ / numbers.size
end

puts "before"
puts average([1, 2, 3])
