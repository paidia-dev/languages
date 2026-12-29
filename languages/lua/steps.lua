-- Watches a program for the output `steps`, and tells the worker each place that it comes to, as ../frames.ts has it.
-- The worker puts four assignments before this chunk (./steps.ts): `first` and `last`, the reader's lines; `begins`,
-- the line on which a statement begins, for its other lines; `names`, the name of the function that begins on a line.
-- playground.c calls the function that this chunk returns, and gives it
--   tell(text)
--   calls(coroutine): { depth, function, line, … } for each call of the program's functions, the innermost first;
--     a call's depth is how many there are below it
--   locals(coroutine, depth, from): { name, value, … } and how many, of one call; `from`: where in the code the
--     statement began that has just run, for the names whose block ended with it, or -1.
local tell, calls, locals = ...

-- What a program may change of the library is not used later.
local getinfo, getupvalue, running, status = debug.getinfo, debug.getupvalue, coroutine.running, coroutine.status
local rawget, rawlen, select, tostring, type, next = rawget, rawlen, select, tostring, type, next
local byte, find, format, gsub, sub = string.byte, string.find, string.format, string.gsub, string.sub
local concat, sort, kind_of = table.concat, table.sort, math.type
local loaded, globals = package.loaded, _G

-- What a value may take: its characters, the items of a table, how deep it goes, and how many items are looked at.
local LENGTH, ITEMS, DEPTH, LOOKED = 200, 20, 6, 1000
-- The calls that are shown, the innermost ones.
local CALLS = 6

local ESCAPES = { ["\n"] = "\\n", ["\t"] = "\\t", ["\r"] = "\\r", ['"'] = '\\"', ["\\"] = "\\\\" }

local function escape(character) return ESCAPES[character] or format("\\%d", byte(character)) end

-- Of the value being written: the room that is left, and the tables that the part is in. Of the part that ended last, at
-- the end the whole: whether it has more than is written, and of a table, as ../frames.ts has it, how many values are
-- written in it and the number of the first.
local room, around, deep, is_cut, count, first
local text_of

local function quoted(text)
  if #text <= LENGTH then return '"' .. gsub(text, '[%c"\\]', escape) .. '"' end
  is_cut = true
  -- No character of several bytes is cut in two.
  text = gsub(sub(text, 1, LENGTH), "[\xC0-\xFF][\x80-\xBF]*$", "")
  return '"' .. gsub(text, '[%c"\\]', escape) .. "…"
end

local function name_of(value)
  local info = getinfo(value, "S")
  return info.source == "=main.lua" and names[info.linedefined] or nil
end

local function is_before(a, b)
  if type(a) == type(b) and (type(a) == "string" or type(a) == "number") then return a < b end
  return type(a) == "number" or (type(a) == "string" and type(b) ~= "number")
end

local function table_text(value)
  if around[value] or deep == DEPTH or room < 0 then return "{…}" end
  around[value], deep = true, deep + 1
  local parts, length, keys = {}, rawlen(value), {}
  -- Gives whether there is room for more.
  local function add(before, one)
    if #parts == ITEMS or room < 0 then
      parts[#parts + 1] = "…"
      return false
    end
    parts[#parts + 1] = before .. text_of(one)
    room = room - #parts[#parts] - 2
    return true
  end
  local is_open = true
  for i = 1, length do
    is_open = add("", rawget(value, i))
    if not is_open then break end
  end
  if is_open then
    local looked = 0
    for key, one in next, value do
      looked = looked + 1
      if looked > length + LOOKED then break end
      local is_item = kind_of(key) == "integer" and key >= 1 and key <= length
      -- The functions of a class or a module are in the text, and names like `__index` are Lua's.
      local is_told = type(one) == "function" or (type(key) == "string" and sub(key, 1, 2) == "__")
      if not is_item and not is_told then keys[#keys + 1] = key end
    end
    sort(keys, is_before)
    for i = 1, #keys do
      local key = keys[i]
      local is_name = type(key) == "string" and find(key, "^[%a_][%w_]*$")
      local before = is_name and key or "[" .. text_of(key) .. "]"
      is_open = add(before .. " = ", rawget(value, key))
      if not is_open then break end
    end
  end
  around[value], deep = nil, deep - 1
  -- In a table with a list and with named fields only the names stand above the values.
  is_cut, count, first = not is_open, #parts, #keys == 0 and 1 or "-"
  return "{" .. concat(parts, ", ") .. "}"
end

function text_of(value)
  local kind = type(value)
  if kind == "string" then return quoted(value) end
  if kind == "table" then return table_text(value) end
  if kind == "function" then return "function " .. (name_of(value) or "") end
  if kind == "thread" then return "coroutine, " .. status(value) end
  -- An open file is a userdata; the program may have a word for how it reads.
  if kind == "userdata" then return kind end
  return tostring(value)
end

local function write(value)
  room, around, deep, is_cut = LENGTH, {}, 0, false
  return (gsub(text_of(value), " $", ""))
end

local function functions_in(value)
  local count = 0
  for _, one in next, value do
    if type(one) == "function" then count = count + 1 end
    if count > LOOKED then break end
  end
  return count
end

-- Adds the line of a variable, but for a module and for a function under its own name: the text has those.
local function add(lines, name, value)
  local kind = type(value)
  if kind == "function" and name_of(value) == name then return end
  local said, object = "", ""
  count, first = "", ""
  local text = write(value)
  if kind == "table" then
    for _, module in next, loaded do
      if module == value then return end
    end
    object = format("%p", value)
    local functions = functions_in(value)
    if is_cut and rawlen(value) > 0 then said = rawlen(value) .. " items"
    elseif functions > 0 then said = functions .. (functions == 1 and " function" or " functions") end
  elseif kind == "string" and is_cut then said = #value .. " bytes" end
  lines[#lines + 1] = concat({ name, text, said, object, count, first }, "\t")
end

local known, new_globals = {}, {}
for name in next, globals do known[name] = true end

local function add_globals(lines)
  for name in next, globals do
    if type(name) == "string" and not known[name] then
      known[name], new_globals[#new_globals + 1] = true, name
    end
  end
  for i = 1, #new_globals do
    local value = rawget(globals, new_globals[i])
    if value ~= nil then add(lines, new_globals[i], value) end
  end
end

-- Adds the variables of a call, and gives their names. `seen`: those of the calls around it.
local function add_locals(lines, one, from, seen)
  local found, count = locals(one.thread, one.depth, from)
  -- Of two with one name the later is meant.
  local own, order = {}, {}
  for i = 1, 2 * count, 2 do
    local name = found[i]
    if name and sub(name, 1, 1) ~= "(" then
      if not own[name] then order[#order + 1] = name end
      own[name] = i + 1
    end
  end
  for i = 1, #order do add(lines, order[i], found[own[order[i]]]) end
  -- What it keeps of a function that has ended.
  for i = 1, one.info.what == "main" and 0 or 255 do
    local name, value = getupvalue(one.run, i)
    if not name then break end
    if name ~= "_ENV" and not own[name] and not seen[name] then add(lines, name, value) end
  end
  for name in next, own do seen[name] = true end
end

-- The coroutines that are under way, each resumed by the one before it.
local chain = {}
-- By its coroutine and its depth, what is known of each call: its number, and the statement that it is at.
local under_way = setmetatable({}, { __mode = "k" })
local numbers = 0

local function enter(thread)
  local at = #chain
  while at > 0 and chain[at] ~= thread do at = at - 1 end
  if at == 0 then
    chain[#chain + 1] = thread
    under_way[thread] = under_way[thread] or {}
  end
  for i = #chain, at + 1, -1 do
    if at > 0 then chain[i] = nil end
  end
end

-- The calls that are under way, the innermost first.
local function all_calls()
  local all = {}
  for i = #chain, 1, -1 do
    local found = calls(chain[i])
    for k = 1, #found, 3 do
      all[#all + 1] = {
        thread = chain[i],
        depth = found[k],
        run = found[k + 1],
        line = found[k + 2],
        info = getinfo(found[k + 1], "S"),
        state = under_way[chain[i]][found[k]] or {},
      }
    end
  end
  return all
end

-- Adds what a call returns.
local function add_returned(lines, count, value, ...)
  if count < 2 then
    if count == 1 then add(lines, "returns", value) end
    return
  end
  local texts = {}
  for i = 1, count do texts[i] = write((select(i, value, ...))) end
  lines[#lines + 1] = "returns\t" .. concat(texts, ", ")
end

-- `event`: a call begins or returns, it comes to a line, or it goes on after another coroutine ran. `at`: where that is
-- in the code, and `is_back` whether it jumped there. After them `count` values that it returns.
local function watch(event, line, at, is_back, count, ...)
  local thread = running()
  enter(thread)
  local all = all_calls()
  local this = all[1]
  if not this then return end
  if event == "call" or event == "tail call" then
    numbers = numbers + 1
    under_way[thread][this.depth] = { number = numbers }
    return
  end
  local place, begun, from = line, 0, -1
  if event == "line" then
    local begin = begins[line] or line
    if this.state.line == begin and not is_back then return end
    from = this.state.at or -1
    this.state.line, this.state.at = begin, at
    -- The `end` of the function itself, for whoever calls it: nothing runs there.
    if line == this.info.lastlinedefined and begin <= this.info.linedefined and begin < line then place = 0 end
  else
    local goes_on = event == "return" and all[2] or event ~= "return" and this
    place, begun = goes_on and goes_on.line or 0, 1
    if event == "return" then from = this.state.at or -1 end
  end

  local lines, seen = { "", "\t0\tProgram" }, {}
  add_globals(lines)
  local shown = {}
  local left = 0
  for i = 1, #all do
    if all[i].info.what == "main" then add_locals(lines, all[i], i == 1 and from or -1, seen)
    elseif #shown < CALLS then shown[#shown + 1] = all[i]
    else left = left + 1 end
  end
  for i = #shown, 1, -1 do
    local one = shown[i]
    lines[#lines + 1] = concat({ "", one.state.number or 0, name_of(one.run) or "function" }, "\t")
    add_locals(lines, one, i == 1 and from or -1, seen)
  end
  if event == "return" and this.info.what ~= "main" then add_returned(lines, count, ...) end
  lines[1] = concat({ place, begun, left }, "\t")
  tell(concat(lines, "\n"))
end

return watch, first, last
