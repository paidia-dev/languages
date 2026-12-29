# In which years is your birthday on a Saturday? `(2027..)` has no end, and `lazy` asks for
# one year at a time, until there are enough.
require "date"

month, day = 6, 14

saturdays = (2027..).lazy
  .select { |year| Date.valid_date?(year, month, day) }
  .map { |year| Date.new(year, month, day) }
  .select(&:saturday?)

puts "Parties without work the next day:"
saturdays.first(5).each { |date| puts date.strftime("  %-d %B %Y") }

# With 29 February the first one is far away. A lazy search still finds it.
leap = (2027..).lazy.select { Date.valid_date?(it, 2, 29) }.find { Date.new(it, 2, 29).saturday? }
puts "Born on 29 February? Wait for #{leap}."
