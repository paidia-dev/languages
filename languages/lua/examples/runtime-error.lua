-- An error at run time: the message, the line and the stack at that point.
local function divide(a, b)
  return a // b
end

print(divide(7, 2))
print(divide(1, 0))
