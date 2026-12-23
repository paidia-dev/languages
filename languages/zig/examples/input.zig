// Standard input and the arguments are the fields below the code.
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    var stdin_buffer: [256]u8 = undefined;
    var stdin = std.Io.File.stdin().reader(init.io, &stdin_buffer);
    const in = &stdin.interface;

    const name = try in.takeDelimiter('\n') orelse "";
    std.debug.print("Hello, {s}!\n", .{if (name.len > 0) name else "world"});

    // Every number after the name.
    var total: f64 = 0;
    while (try in.takeDelimiter('\n')) |line| {
        total += std.fmt.parseFloat(f64, line) catch continue;
    }
    std.debug.print("The sum is {d}\n", .{total});

    const args = try init.minimal.args.toSlice(init.arena.allocator());
    for (args[1..], 1..) |arg, i| {
        std.debug.print("Argument {d}: {s}\n", .{ i, arg });
    }
}
