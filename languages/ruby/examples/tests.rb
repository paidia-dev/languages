# Your code: Check runs the exercise's tests on it.
# "x" is a day with training, "." one without. How many days in a row is the longest streak?
def longest_streak(days)
  days.split(".").map(&:size).max || 0
end

puts longest_streak("xx.xxxx.x")
