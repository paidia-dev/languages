// How long does a download take? Type its size in gigabytes and the
// speed of your line in megabits a second. A byte has eight bits.
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    var stdout = std.Io.File.stdout().writer(init.io, &.{});
    const out = &stdout.interface;
    var buffer: [80]u8 = undefined;
    var stdin = std.Io.File.stdin().reader(init.io, &buffer);

    while (try stdin.interface.takeDelimiter('\n')) |line| {
        var numbers = std.mem.tokenizeScalar(u8, line, ' ');
        const size = try std.fmt.parseFloat(f64, numbers.next() orelse continue);
        const speed = try std.fmt.parseFloat(f64, numbers.next() orelse "50");
        const seconds: u64 = @intFromFloat(size * 8000 / speed);
        try out.print("{d} GB at {d} Mbit/s: {d} h {d:0>2} min\n", .{
            size, speed, seconds / 3600, seconds / 60 % 60,
        });
    }
}
