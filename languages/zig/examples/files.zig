// A sign for the door. Its letters are drawn in font.txt.
const std = @import("std");
const font = @import("font.zig");

const text = "OPEN";

pub fn main(init: std.process.Init) !void {
    var stdout = std.Io.File.stdout().writer(init.io, &.{});
    const out = &stdout.interface;
    for (0..5) |row| {
        for (text) |letter| {
            for (font.signs[letter][row]) |dot|
                try out.writeAll(if (dot) "██" else "  ");
            try out.writeAll("  ");
        }
        try out.writeAll("\n");
    }
}
