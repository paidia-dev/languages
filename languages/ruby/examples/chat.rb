# A family's chat in numbers: who writes, how much, and when?
chat = <<~CHAT
  08:02 Mum: Good morning! Who takes the dog out?
  08:03 Tim: not me
  08:15 Mum: Tim?
  12:40 Dad: I found a sofa. It is green.
  12:41 Mum: How green?
  18:20 Tim: when is dinner
  18:21 Tim: hello?
  18:22 Dad: Very green. It is in the car.
  18:23 Mum: Oh no
  18:24 Tim: does the sofa bring dinner
CHAT

messages = chat.scan(/^(\d\d):\d\d (\w+): (.+)$/)

messages.group_by { |_, name, _| name }.each do |name, sent|
  words = sent.sum { |_, _, text| text.split.size }
  puts "#{name} #{("●" * sent.size).ljust(5)} #{words.fdiv(sent.size).round(1)} words each"
end

hour, busiest = messages.group_by(&:first).max_by { |_, sent| sent.size }
puts "Busiest: from #{hour}:00, #{busiest.size} messages"
puts "Questions: #{messages.count { |_, _, text| text.end_with?("?") }}"
