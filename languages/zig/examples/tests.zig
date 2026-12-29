// Words in Morse code. The tests also ask what happens without memory.
const std = @import("std");
const testing = std.testing;

const codes = [26][]const u8{
    ".-",   "-...", "-.-.", "-..",  ".",   "..-.", "--.",  "....", "..",
    ".---", "-.-",  ".-..", "--",   "-.",  "---",  ".--.", "--.-", ".-.",
    "...",  "-",    "..-",  "...-", ".--", "-..-", "-.--", "--..",
};

/// The caller frees the text.
fn morse(gpa: std.mem.Allocator, word: []const u8) ![]u8 {
    var signals: std.ArrayList(u8) = .empty;
    errdefer signals.deinit(gpa);
    for (word) |letter| {
        if (!std.ascii.isAlphabetic(letter)) return error.NotALetter;
        try signals.appendSlice(gpa, codes[std.ascii.toLower(letter) - 'a']);
        try signals.append(gpa, ' ');
    }
    return signals.toOwnedSlice(gpa);
}

test "SOS is three short, three long, three short" {
    // This allocator fails a test that does not give its memory back.
    const signals = try morse(testing.allocator, "SOS");
    defer testing.allocator.free(signals);
    try testing.expectEqualStrings("... --- ... ", signals);
}

test "there is no code for a heart" {
    try testing.expectError(error.NotALetter, morse(testing.allocator, "I<3U"));
}

test "no memory is an error, not a crash" {
    try testing.expectError(error.OutOfMemory, morse(testing.failing_allocator, "SOS"));
}
