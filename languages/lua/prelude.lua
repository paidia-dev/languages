-- Runs before every program, in its fresh state. `__pg_write(stream, text)` is
-- the host's: stream 1 is stdout, 2 is stderr. Output goes to it as the
-- program writes, not at a newline; `print` and `io.write` have no other path.
local write = __pg_write
__pg_write = nil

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

-- There is no process to leave: say so rather than end the worker.
function os.exit() error("os.exit is not available here", 2) end
