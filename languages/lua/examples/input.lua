-- Hangman: each line of the input is a guess. An argument is another secret word.
local secret = arg[1] or "lantern"
local tried, wrong = "", 0

for letter in io.lines() do
  tried = tried .. letter
  if not secret:find(letter, 1, true) then wrong = wrong + 1 end

  -- [^abc] is every letter but a, b and c.
  local shown = secret:gsub("[^" .. tried .. "]", "_")
  print(("%s  %s  %s"):format(letter, shown:gsub(".", "%0 "), ("x"):rep(wrong)))
  if shown == secret then
    print("Found, with " .. wrong .. " wrong.")
    return
  end
end
print("It was " .. secret .. ".")
