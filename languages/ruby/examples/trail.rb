# A hiking trail knows how to go through its heights. `Enumerable` adds the rest:
# `max`, `each_cons`, `sum` and some fifty more methods.
class Trail
  include Enumerable

  def initialize(*heights) = @heights = heights

  def each(&) = @heights.each(&)

  # The metres that go up, from each kilometre to the next.
  def climb = each_cons(2).sum { |from, to| [to - from, 0].max }

  def picture(rows = 7)
    lowest, highest = minmax
    levels = map { |height| (height - lowest) * rows / (highest - lowest) }
    rows.downto(0).map { |row| levels.map { |level| level < row ? "  " : "██" }.join }
  end
end

trail = Trail.new(610, 640, 720, 860, 990, 940, 900, 1050, 1210, 1380, 1290, 1010, 800, 610)

puts trail.picture
puts "\n#{trail.count - 1} km, #{trail.climb} m up"
puts "The top is at #{trail.max} m, after #{trail.find_index(trail.max)} km."
steep = trail.each_cons(2).max_by { |from, to| to - from }
puts "Steepest: #{steep.join(" m to ")} m"
