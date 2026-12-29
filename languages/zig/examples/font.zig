const std = @import("std");

/// Five rows of three dots for each sign. The compiler reads the font,
/// so the program has the dots alone, and a row too few is an error now.
pub const signs = read: {
    @setEvalBranchQuota(20_000);
    var table: [128][5][3]bool = @splat(@splat(@splat(false)));
    var lines = std.mem.tokenizeScalar(u8, @embedFile("font.txt"), '\n');
    while (lines.next()) |line| {
        var rows = std.mem.tokenizeScalar(u8, line[1..], ' ');
        for (&table[line[0]]) |*row| {
            for (row, rows.next().?) |*dot, mark| dot.* = mark == 'X';
        }
    }
    break :read table;
};
