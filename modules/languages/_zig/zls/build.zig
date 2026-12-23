//! Builds ZLS for the page (./zls.zig; ../toolchain.nix).

const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.resolveTargetQuery(.{ .cpu_arch = .wasm32, .os_tag = .wasi });
    const optimize = b.standardOptimizeOption(.{});
    const zls = b.dependency("zls", .{ .target = target, .optimize = optimize });
    const program = b.addExecutable(.{
        .name = "zls",
        .root_module = b.createModule(.{
            .root_source_file = b.path("zls.zig"),
            .target = target,
            .optimize = optimize,
            .strip = true,
            .imports = &.{.{ .name = "zls", .module = zls.module("zls") }},
        }),
    });
    program.entry = .disabled;
    program.rdynamic = true;
    b.installArtifact(program);
}
