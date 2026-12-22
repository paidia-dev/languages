-- Runs before every program, in its fresh state. `__pg_write(stream, text)` is
-- the host's: stream 1 is stdout, 2 is stderr. Output goes to it as the
-- program writes, not at a newline; `print` and `io.write` have no other path.
-- The worker puts three assignments before this chunk: `__pg_stdin`, the text the
-- standard input reads, `__pg_argv`, the list of arguments (`arg[1]` on), and
-- `__pg_available`, the names of the modules that the site's libraries have.
-- `__pg_library(path)` is the host's too: the text of a file of theirs.
local write = __pg_write
__pg_write = nil
local input, position = __pg_stdin or "", 1
local arguments = __pg_argv or {}
local library, available = __pg_library, __pg_available
__pg_stdin, __pg_argv, __pg_library, __pg_available = nil, nil, nil, nil

local tostring, select, type, error = tostring, select, type, error
local stdout, stderr = io.stdout, io.stderr
local file = getmetatable(stdout).__index

-- The callers wrap `put(...)` in parentheses: a tail call would drop their frame,
-- and `error`'s level 3 would then name no line of the program.
local function put(stream, f, ...)
  for i = 1, select("#", ...) do
    local v = select(i, ...)
    local t = type(v)
    if t ~= "string" and t ~= "number" then
      error("bad argument #" .. i .. " to 'write' (string expected, got " .. t .. ")", 3)
    end
    write(stream, tostring(v))
  end
  return f
end

function print(...)
  local n = select("#", ...)
  for i = 1, n do
    write(1, tostring((select(i, ...))))
    if i < n then write(1, "\t") end
  end
  write(1, "\n")
end

local file_write = file.write
function file.write(f, ...)
  if f == stdout then return (put(1, f, ...)) end
  if f == stderr then return (put(2, f, ...)) end
  return file_write(f, ...)
end

function io.write(...) return (put(1, stdout, ...)) end

-- The standard input is the text the reader gave: `io.read`, `io.lines()` and the
-- methods of `io.stdin` read it with the formats of Lua's own `read`.
local stdin = io.stdin
local ipairs, tonumber, unpack, pack = ipairs, tonumber, table.unpack, table.pack
local number_patterns = {
  "^[+-]?0[xX]%x*%.?%x*[pP][+-]?%d+",
  "^[+-]?0[xX]%x*%.?%x*",
  "^[+-]?%d+%.?%d*[eE][+-]?%d+",
  "^[+-]?%.%d+[eE][+-]?%d+",
  "^[+-]?%d+%.?%d*",
  "^[+-]?%.%d+",
}

local function read_one(format)
  if type(format) == "number" then
    if position > #input then return nil end
    local text = input:sub(position, position + format - 1)
    position = position + #text
    return text
  end
  if type(format) ~= "string" then error("bad argument to 'read' (invalid format)", 3) end
  local letter = format:match("^%*?(.)")
  if letter == "l" or letter == "L" then
    if position > #input then return nil end
    local stop = input:find("\n", position, true)
    local line
    if stop then
      line = input:sub(position, letter == "L" and stop or stop - 1)
      position = stop + 1
    else
      line = input:sub(position)
      position = #input + 1
    end
    return line
  elseif letter == "a" then
    local rest = input:sub(position)
    position = #input + 1
    return rest
  elseif letter == "n" then
    local _, blank = input:find("^%s*", position)
    local start = blank + 1
    for _, pattern in ipairs(number_patterns) do
      local first, last = input:find(pattern, start)
      if first then
        local value = tonumber(input:sub(first, last))
        if value then
          position = last + 1
          return value
        end
      end
    end
    position = start
    return nil
  end
  error("bad argument to 'read' (invalid format)", 3)
end

local function read(...)
  local count = select("#", ...)
  if count == 0 then return read_one("l") end
  local results = {}
  for i = 1, count do
    results[i] = read_one((select(i, ...)))
    if results[i] == nil then
      count = i
      break
    end
  end
  return unpack(results, 1, count)
end

local file_read, file_lines = file.read, file.lines
function file.read(f, ...)
  if f == stdin then return read(...) end
  return file_read(f, ...)
end

function file.lines(f, ...)
  if f == stdin then
    local formats = pack(...)
    return function() return read(unpack(formats, 1, formats.n)) end
  end
  return file_lines(f, ...)
end

local io_lines = io.lines
function io.lines(name, ...)
  if name == nil then return stdin:lines(...) end
  return io_lines(name, ...)
end

function io.read(...) return read(...) end

-- `arg` as the standalone interpreter has it: the script's name at 0, then the arguments.
arg = { [0] = "main.lua" }
for i, value in ipairs(arguments) do arg[i] = value end

-- `require` finds the site's libraries by `package.path`, as Lua finds files. There is nothing
-- else to find, and no C library.
package.path, package.cpath = "?.lua;?/init.lua", ""
local load, searchers = load, package.searchers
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

-- There is no process to leave: say so rather than end the worker.
function os.exit() error("os.exit is not available here", 2) end
