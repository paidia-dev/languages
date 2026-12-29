-- Where in the cinema can three friends sit together? # is taken, . is free.
local friends = 3
local rows = {
  "##.#.#.##.#",
  "#.##.##..##",
  "##..#.##.##",
  "#.#...###..",
  "..##.####.#",
}

-- A pattern of as many dots as there are friends: %. is a dot, . is anything.
local pattern = ("%."):rep(friends)

local found
print("       " .. ("="):rep(#rows[1]) .. "  the screen\n")
for n, row in ipairs(rows) do
  local first, last = row:find(pattern)
  if first and not found then
    found = ("Row %d, seats %d to %d"):format(n, first, last)
    row = row:sub(1, first - 1) .. ("●"):rep(friends) .. row:sub(last + 1)
  end
  print("row " .. n .. "  " .. row)
end
print("\n" .. (found or "Not together, but there are single seats."))
