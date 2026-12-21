# A class gets a module's methods by saying how to go through its items.
class Playlist
  include Enumerable

  def initialize(*songs) = @songs = songs

  def <<(song)
    @songs << song
    self
  end

  def each(&) = @songs.each(&)
end

list = Playlist.new("Hurricane", "Alabama")
list << "Feeling Good" << "Sinnerman"

puts list.sort.join(", ")
puts list.map(&:size).sum
p list.partition { |song| song.include?(" ") }
p list.each_slice(3).to_a
