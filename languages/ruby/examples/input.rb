# The input and the arguments are the two fields below the code.
name = $stdin.gets&.chomp
name = "world" if name.nil? || name.empty?
puts "Hello, #{name}!"
puts "Arguments: #{ARGV.empty? ? "none" : ARGV.join(", ")}"
