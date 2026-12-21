# Count words with a block, and format the result.
text = "the quick brown fox jumps over the lazy dog and the cat"

counts = text.split.tally
counts.sort_by { |word, n| [-n, word] }.first(3).each do |word, n|
  puts "#{word.ljust(6)} #{"*" * n}"
end

puts "longest: #{text.split.max_by(&:length).upcase}"
