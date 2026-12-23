const std = @import("std");

const Account = struct {
    balance: u32,

    fn withdraw(account: *Account, amount: u32) !void {
        if (amount > account.balance) return error.InsufficientFunds;
        account.balance -= amount;
    }
};

fn spend(account: *Account, amounts: []const u32) !void {
    for (amounts) |amount| {
        try account.withdraw(amount);
        std.debug.print("{d} spent, {d} left\n", .{ amount, account.balance });
    }
}

pub fn main() !void {
    var account: Account = .{ .balance = 100 };
    // The third is too much. The error goes up through each `try`, and Zig tells its way.
    try spend(&account, &.{ 30, 50, 40 });
}

// A test that an error ends has failed, and tells its way too.
test "an account pays what is asked" {
    var account: Account = .{ .balance = 10 };
    try spend(&account, &.{ 4, 7 });
}
