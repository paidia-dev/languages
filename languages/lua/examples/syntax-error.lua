-- A block that is never closed: Lua names the line where it gave up.
local total = 0
for i = 1, 3 do
  total = total + i
print(total)
