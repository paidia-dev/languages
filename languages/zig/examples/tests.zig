const std = @import("std");
const testing = std.testing;

/// Gives the words of a text, in the order of the alphabet; the caller frees the list.
fn sortedWords(gpa: std.mem.Allocator, text: []const u8) ![][]const u8 {
    var words: std.ArrayList([]const u8) = .empty;
    defer words.deinit(gpa);
    var rest = std.mem.tokenizeScalar(u8, text, ' ');
    while (rest.next()) |word| try words.append(gpa, word);
    std.mem.sortUnstable([]const u8, words.items, {}, before);
    return words.toOwnedSlice(gpa);
}

fn before(_: void, a: []const u8, b: []const u8) bool {
    return std.mem.lessThan(u8, a, b);
}

test "words are sorted" {
    // This allocator fails a test that does not give its memory back.
    const words = try sortedWords(testing.allocator, "pear apple fig");
    defer testing.allocator.free(words);
    try testing.expectEqual(3, words.len);
    try testing.expectEqualStrings("apple", words[0]);
}

test "an empty text has no words" {
    const words = try sortedWords(testing.allocator, "");
    defer testing.allocator.free(words);
    try testing.expectEqual(0, words.len);
}

test "no memory is an error, not a crash" {
    try testing.expectError(error.OutOfMemory, sortedWords(testing.failing_allocator, "a b"));
}
