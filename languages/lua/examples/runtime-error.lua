-- What is not in a table is nil, and nil has no fields: Lua says which name was nil.
local rooms = {
  hall = { says = "A cold hall. The stairs go up." },
  library = { says = "Books up to the ceiling." },
}

local function look(room)
  return room.says
end

print(look(rooms.hall))
print(look(rooms.attic))
