-- Strings, a loop and the standard library.
local words = { "lua", "is", "a", "small", "language" }

for i, word in ipairs(words) do
  print(i, word:upper(), #word)
end

local sentence = table.concat(words, " ")
print(sentence)
print(("%s has %d characters"):format(sentence, #sentence))
print(sentence:gsub("a", "A"))

for key, value in string.gmatch("a=1, b=2, c=3", "(%w+)=(%w+)") do
  io.write(key, " -> ", value, "\n")
end
