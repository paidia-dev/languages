const std = @import("std");

const Shape = union(enum) {
    circle: f64,
    rectangle: struct { width: f64, height: f64 },

    fn area(shape: Shape) f64 {
        return switch (shape) {
            .circle => |radius| std.math.pi * radius * radius,
            .rectangle => |r| r.width * r.height,
        };
    }
};

pub fn main(init: std.process.Init) !void {
    const shapes = [_]Shape{
        .{ .circle = 1 },
        .{ .rectangle = .{ .width = 3, .height = 4 } },
    };

    var buffer: [256]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(init.io, &buffer);
    const out = &stdout.interface;
    for (shapes) |shape| {
        try out.print("{t}: {d:.2}\n", .{ shape, shape.area() });
    }
    try out.flush();
}
