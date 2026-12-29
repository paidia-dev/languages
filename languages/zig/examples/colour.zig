// A small screen keeps a colour in two bytes in place of three.
// Our eyes see green best, so green gets a bit more.
const std = @import("std");

const Small = packed struct(u16) { blue: u5, green: u6, red: u5 };

pub fn main(init: std.process.Init) !void {
    var stdout = std.Io.File.stdout().writer(init.io, &.{});
    const out = &stdout.interface;

    const colours = [_][3]u8{ .{ 255, 140, 0 }, .{ 70, 130, 180 }, .{ 0, 100, 60 } };
    for (colours) |colour| {
        const red, const green, const blue = colour;
        const small: Small = .{
            .red = @intCast(red >> 3),
            .green = @intCast(green >> 2),
            .blue = @intCast(blue >> 3),
        };
        const bytes: u16 = @bitCast(small);
        try out.print("#{X:0>2}{X:0>2}{X:0>2}  {b:0>5} {b:0>6} {b:0>5}  {X:0>4}\n", .{
            red, green, blue, small.red, small.green, small.blue, bytes,
        });
    }
}
