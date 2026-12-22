rockspec_format = "3.0"
package = "counter"
version = "1.0-1"
source = { url = "git+https://example.com/counter.git" }
description = { summary = "Counts", license = "MIT OR Apache-2.0" }
dependencies = { "lua >= 5.4" }
build = { type = "builtin", modules = { ["counter.up"] = "src/up.lua" } }
