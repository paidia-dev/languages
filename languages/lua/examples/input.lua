-- The input and the arguments are the two fields below the code.
local name = io.read("l")
if name == nil or name == "" then name = "world" end
print("Hello, " .. name .. "!")
print("Arguments: " .. (#arg > 0 and table.concat(arg, ", ") or "none"))
