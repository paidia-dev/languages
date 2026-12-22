local up = {}

-- Counts from one number to another.
function up.to(first, last)
  local all = {}
  for n = first, last do all[#all + 1] = n end
  return all
end

return up
