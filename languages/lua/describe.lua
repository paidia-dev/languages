-- Loads the module `arg[1]` and tells what it is, for the editor (./libraries.ts): one record for
-- the module and one for each of its members, on the standard error. A record starts with the
-- character 30 and its fields end with 31: name, type, and of a function its parameters, file and
-- line.
local function tell(name, value, called)
  local fields = { name, type(value) }
  local metatable = type(value) == "table" and debug.getmetatable(value)
  local call = metatable and rawget(metatable, "__call")
  if type(call) == "function" then return tell(name, call, true) end
  if type(value) == "function" then
    local info = debug.getinfo(value, "Su")
    local parameters = {}
    -- The first argument of `__call` is the value itself.
    for i = called and 2 or 1, info.nparams do
      parameters[#parameters + 1] = debug.getlocal(value, i)
    end
    if info.isvararg then parameters[#parameters + 1] = "..." end
    fields[3] = table.concat(parameters, ", ")
    fields[4] = info.source
    fields[5] = info.linedefined
  end
  io.stderr:write("\30", table.concat(fields, "\31"), "\31")
end

local told = {}
local function members(holder)
  for name, value in next, holder do
    if type(name) == "string" and name:match("^[%a_][%w_]*$") and not told[name] then
      told[name] = true
      tell(name, value)
    end
  end
  -- What the module inherits, as a class does.
  local metatable = debug.getmetatable(holder)
  local index = metatable and rawget(metatable, "__index")
  if type(index) == "table" and not told[index] then
    told[index] = true
    members(index)
  end
end

local module = require(arg[1])
tell("", module)
if type(module) == "table" then members(module) end
