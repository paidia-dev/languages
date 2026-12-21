# Standard input and the arguments are the fields below the code (`inputs`).
name = $stdin.gets&.chomp
name = "world" if name.nil? || name.empty?
puts "Hello, #{name}!"
puts "Arguments: #{ARGV.empty? ? "none" : ARGV.join(", ")}"
