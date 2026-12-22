-- A module that needs a library which is not there: the build must stop.
local socket = require("socket")
return { get = socket.http }
