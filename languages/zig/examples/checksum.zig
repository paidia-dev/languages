// Did the message arrive whole? Its checksum tells.
const std = @import("std");

// The compiler works out this table. The program only reads it.
const table = made: {
    @setEvalBranchQuota(9000);
    var entries: [256]u32 = undefined;
    for (&entries, 0..) |*entry, n| {
        entry.* = n;
        for (0..8) |_|
            entry.* = (entry.* >> 1) ^ (0xEDB88320 * (entry.* & 1));
    }
    break :made entries;
};

fn crc32(message: []const u8) u32 {
    var sum: u32 = 0xFFFFFFFF;
    for (message) |byte|
        sum = (sum >> 8) ^ table[(sum ^ byte) & 0xFF];
    return ~sum;
}

pub fn main(init: std.process.Init) !void {
    var stdout = std.Io.File.stdout().writer(init.io, &.{});
    const out = &stdout.interface;

    const sent = "Land at 47 degrees north";
    const received = "Land at 41 degrees north";
    try out.print("{s}  {X:0>8}\n", .{ sent, crc32(sent) });
    try out.print("{s}  {X:0>8}\n", .{ received, crc32(received) });
    const whole = crc32(sent) == crc32(received);
    try out.print("{s}\n", .{if (whole) "It is whole." else "It is damaged."});
}
