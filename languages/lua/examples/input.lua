-- Standard input and the arguments are the fields below the code (`inputs`).
local name = io.read("l")
if name == nil or name == "" then name = "world" end
print("Hello, " .. name .. "!")
print("Arguments: " .. (#arg > 0 and table.concat(arg, ", ") or "none"))
