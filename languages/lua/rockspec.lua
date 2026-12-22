-- Reads the rockspec `arg[1]`, which is a program in Lua, and tells what ./libraries.ts needs of
-- it on the standard error: records that start with the character 30, of fields that end with 31.
-- `package`, `version`, `license` and `type` have one value; `module` has a name and the file, or
-- no file if the module is not one file of Lua.
local function tell(...) io.stderr:write("\30", table.concat({ ... }, "\31"), "\31") end

local spec = {}
assert(load(arg[1], "=rockspec", "t", spec))()

local function one(name, value)
  if type(value) == "string" then tell(name, value) end
end
local build = type(spec.build) == "table" and spec.build or {}
one("package", spec.package)
one("version", spec.version)
one("license", type(spec.description) == "table" and spec.description.license)
one("type", build.type)
local install = type(build.install) == "table" and build.install.lua
for _, modules in ipairs({ build.modules or false, install or false }) do
  if type(modules) == "table" then
    for key, file in pairs(modules) do
      local source = type(file) == "string" and file:match("%.lua$") and file
      -- One that `install` only lists is named by its file.
      local name = type(key) == "string" and key or tostring(file):match("([^/]*)%.lua$") or key
      if source then tell("module", name, source) else tell("module", name) end
    end
  end
end
