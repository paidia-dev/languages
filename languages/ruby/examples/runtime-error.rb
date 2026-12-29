# An exception nobody rescues ends the program with its place and a hint.
def suitcase(things)
  things.lenght > 3 ? "Take the large one." : "A bag is enough."
end

puts "Packing for the weekend"
puts suitcase(%w[socks charger book])
