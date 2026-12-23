const std = @import("std");
// A file beside the code: what it declares as `pub` is used by its name.
const stats = @import("stats.zig");

// The text of another file, taken into the program when it is compiled.
const readings = @embedFile("readings.txt");

pub fn main() !void {
    var buffer: [16]f64 = undefined;
    var values: std.ArrayList(f64) = .initBuffer(&buffer);
    var lines = std.mem.tokenizeScalar(u8, readings, '\n');
    while (lines.next()) |line| {
        try values.appendBounded(try std.fmt.parseFloat(f64, line));
    }
    std.debug.print("{d} readings, {d:.1} on average\n", .{
        values.items.len,
        stats.mean(values.items),
    });
}
