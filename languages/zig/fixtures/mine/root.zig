//! Two of a site's own functions, for the check of libraries (modules/languages/zig.nix).

const diffz = @import("diffz");
const units = @import("units.zig");

/// The temperature in kelvin.
pub fn kelvin(celsius: f64) f64 {
    return celsius + units.freezing;
}

/// How many characters are new in a list of differences.
pub fn added(diffs: []const diffz.Diff) usize {
    var count: usize = 0;
    for (diffs) |diff| {
        if (diff.operation == .insert) count += diff.text.len;
    }
    return count;
}
