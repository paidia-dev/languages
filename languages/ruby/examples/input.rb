# Fair teams for the evening: each line of the input is a player and how good they are.
# The argument is the number of teams, two if there is none.
players = $stdin.readlines(chomp: true).map { it.split(" ") }.map { |name, level| [name, level.to_i] }
count = (ARGV.first || 2).to_i

# The strongest players come first, and each goes to the team that is the weakest so far.
teams = Array.new(count) { [] }
players.sort_by { |_, level| -level }.each do |player|
  teams.min_by { |team| [team.sum(&:last), team.size] } << player
end

teams.each.with_index(1) do |team, n|
  puts "Team #{n}, #{team.sum(&:last)} points: #{team.map(&:first).join(", ")}"
end
