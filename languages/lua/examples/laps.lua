-- Lap times that add up and compare like numbers: a metatable says how.
local Time = {}
Time.__index = Time

function Time.new(text)
  local minutes, seconds = text:match("^(%d+):(%d+)$")
  return setmetatable({ seconds = minutes * 60 + seconds }, Time)
end

function Time.__add(a, b) return setmetatable({ seconds = a.seconds + b.seconds }, Time) end
function Time.__lt(a, b) return a.seconds < b.seconds end
function Time.__tostring(t) return ("%d:%02d"):format(t.seconds // 60, t.seconds % 60) end

local laps = { Time.new("4:12"), Time.new("3:58"), Time.new("4:05"), Time.new("3:49") }

local total, best = Time.new("0:00"), laps[1]
for n, lap in ipairs(laps) do
  total = total + lap
  if lap < best then best = lap end
  print(("lap %d  %s  after %5s"):format(n, lap, total))
end
print("The best lap took " .. tostring(best) .. ".")
