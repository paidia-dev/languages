-- A guard in a game. What he says is written from top to bottom, like a play:
-- the coroutine waits at each question, and goes on there with the answer.
local guard = coroutine.wrap(function()
  local name = coroutine.yield("Halt! Who goes there?")
  local tries = 0
  repeat
    tries = tries + 1
    local word = coroutine.yield(tries == 1 and "The password, " .. name .. "?" or "Wrong. Again?")
  until word == "moonlight"
  if tries > 2 then return "At last. In with you, " .. name .. "." end
  return "Welcome, " .. name .. "."
end)

-- In a game the answers come from the player, whole minutes later.
print("Guard: " .. guard())
for _, answer in ipairs({ "Robin", "sunshine", "starlight", "moonlight" }) do
  print("  You: " .. answer)
  print("Guard: " .. guard(answer))
end
