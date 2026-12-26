-- Runs before every program, in its fresh state: the arguments and `require`. All else is Lua's own.
-- The worker puts two assignments before this chunk: `__pg_argv`, the list of arguments (`arg[1]`
-- on), and `__pg_available`, the names of the modules that the site's libraries have.
-- `__pg_library(path)` is the host's: the text of a file of theirs.
local arguments = __pg_argv or {}
local library, available = __pg_library, __pg_available
__pg_argv, __pg_library, __pg_available = nil, nil, nil

-- `arg` as the standalone interpreter has it: the script's name at 0, then the arguments.
arg = { [0] = "main.lua" }
for i, value in ipairs(arguments) do arg[i] = value end

-- `require` finds the site's libraries by `package.path`, as Lua finds files. There is nothing
-- else to find, and no C library.
package.path, package.cpath = "?.lua;?/init.lua", ""
local load, error, searchers = load, error, package.searchers
for i = #searchers, 2, -1 do searchers[i] = nil end
searchers[2] = function(name)
  local place = name:gsub("%.", "/")
  for template in package.path:gmatch("[^;]+") do
    local path = template:gsub("%?", (place:gsub("%%", "%%%%")))
    local text = library(path)
    if text then
      local chunk, message = load(text, "@" .. path, "t")
      if not chunk then error(message, 0) end
      return chunk, path
    end
  end
  if available == "" then return "this playground has no libraries" end
  return "this playground has " .. available
end
