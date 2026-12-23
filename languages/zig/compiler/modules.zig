//! The build script that a site's libraries are read with (../libraries.ts): the packages are its
//! dependencies, each under the number it has in the list, and it says which modules their own build
//! scripts offer. A line for each module: its number, the package that offers it, its name there, the
//! number of objects or C files it links, its root file. A line for each import of a module: its
//! number, the name it is imported by, the number of the module that has that name.

const std = @import("std");
const Module = std.Build.Module;

pub fn build(b: *std.Build) void {
    var all: std.array_hash_map.Auto(*Module, void) = .empty;
    for (b.available_deps) |dependency| {
        const package, _ = dependency;
        const modules = b.dependency(package, .{}).builder.modules;
        for (modules.keys(), modules.values()) |name, module| {
            const at = number(b, &all, module);
            std.debug.print("@offers\t{d}\t{s}\t{s}\n", .{ at, package, name });
        }
    }
    // A module's imports join the list while it is read.
    var at: usize = 0;
    while (at < all.count()) : (at += 1) {
        const module = all.keys()[at];
        std.debug.print("@module\t{d}\t{d}\t{f}\n", .{ at, module.link_objects.items.len, root(b, module) });
        for (module.import_table.keys(), module.import_table.values()) |name, imported|
            std.debug.print("@import\t{d}\t{s}\t{d}\n", .{ at, name, number(b, &all, imported) });
    }
}

fn number(b: *std.Build, all: *std.array_hash_map.Auto(*Module, void), module: *Module) usize {
    return (all.getOrPut(b.allocator, module) catch @panic("OOM")).index;
}

/// The file of a module, if it is one of its package and not made by its build.
fn root(b: *std.Build, module: *Module) std.Build.Cache.Path {
    if (module.root_source_file) |file| switch (file) {
        .src_path => |own| return own.owner.root.join(b.allocator, own.sub_path) catch @panic("OOM"),
        .dependency => |other| return other.dependency.builder.root.join(b.allocator, other.sub_path) catch @panic("OOM"),
        else => {},
    };
    return .{ .root_dir = .cwd(), .sub_path = "" };
}
