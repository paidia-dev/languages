// Does the fuel last to the ground? The error goes up through each
// `try`, and Zig tells its way.
const std = @import("std");

const Lander = struct {
    fuel: u32, // in kilograms

    fn burn(lander: *Lander, kilograms: u32) !void {
        if (kilograms > lander.fuel) return error.OutOfFuel;
        lander.fuel -= kilograms;
    }
};

fn land(lander: *Lander, burns: []const u32) !void {
    for (burns) |kilograms| {
        try lander.burn(kilograms);
        std.debug.print("{d} kg burnt, {d} kg left\n", .{ kilograms, lander.fuel });
    }
}

pub fn main() !void {
    var lander: Lander = .{ .fuel = 900 };
    try land(&lander, &.{ 300, 450, 200 });
}

// A test that an error ends has failed, and tells its way too.
test "a small lander gets down" {
    var lander: Lander = .{ .fuel = 80 };
    try land(&lander, &.{ 30, 60 });
}
