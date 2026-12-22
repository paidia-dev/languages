// catch-values, try-blocks, null-values, waiting-branches: a `try` in a loop, with another in it
class Lock implements AutoCloseable { public void close() { IO.print("closed "); } }

class Account {
    double balance;
    Account(double balance) { this.balance = balance; }
    void take(double amount) {
        if (amount > balance) throw new IllegalArgumentException("not enough");
        balance -= amount;
    }
}

Account open(double balance) {
    if (balance < 0) throw new IllegalStateException("a debt");
    return new Account(balance);
}

String word(int n) {
    if (n == 1) throw new IllegalStateException("no word");
    return "word" + n;
}

Integer number(int n) {
    if (n == 1) throw new IllegalStateException("no number");
    return n * 1000;
}

int parsed(String text) {
    if (text.equals("?")) throw new IllegalArgumentException("no number");
    return Integer.parseInt(text);
}

void waiting() {
    try { Thread.sleep(0); } catch (InterruptedException e) { IO.println("interrupted"); }
}

int left(int[] numbers) {
    synchronized (numbers) {
        try {
            for (int n : numbers) if (n > 2) break;
            IO.print("body ");
        } finally {
            IO.print("finally ");
            if (numbers.length > 1) throw new IllegalStateException("from finally");
        }
    }
    return numbers.length;
}

int broken(int at) {
    out: synchronized (this) {
        try {
            if (at == 1) break out;
            IO.print("body ");
        } finally {
            IO.print("finally " + at + " ");
            if (at == 1) throw new IllegalStateException("from finally");
        }
    }
    return at;
}

String chosen(int n) {
    String said = "";
    if (n > 0) {
        try {
            if (n == 1) return "early";
            waiting();
            said += "then";
        } catch (RuntimeException e) {
            said += "never";
        }
    } else {
        waiting();
        said += "else";
    }
    return said;
}

String compared(int n) {
    String none = null, text = null;
    if (n > 1) text = "text";
    if (n % 2 == 1) return text == null ? "none" : text;
    return text == none ? "equal" : "other";
}

int ticks(int n) {
    Account none = null;
    try {
        String unused = null;
    } finally {
        IO.print((none == null ? null : none.balance) + " " + n + " ");
        if (n > 1) {
        } else {
            for (int i = 0; i < 2; i++) waiting();
            if (n == 1) return 7;
        }
    }
    return n;
}

// Null, and asked for it after the exception
void missing() {
    Account last = null;
    for (int i = 0; i < 3; i++) {
        Account seen = last;
        try {
            seen.take(i);
            last = new Account(1);
        } catch (NullPointerException e) {
            String word = seen == null ? "none" : "some";
            IO.print(word + " ");
        }
    }
    IO.println();
}

Lock opened(int n) {
    if (n > 9) throw new IllegalStateException("no lock");
    return new Lock();
}

// The lock that was taken is the one that is given back
int locked(Object lock, int left) {
    for (int i = 0; i < 4; i++) {
        try (var other = opened(i)) {
            synchronized (lock) {
                try {
                    lock = "second";
                } catch (ArrayIndexOutOfBoundsException e) {
                    if (i == 2) break;
                }
            }
        } finally {
            left--;
        }
    }
    return left;
}

void main() {
    var account = new Account(1);
    for (double balance : new double[] {50, -1, 20}) {
        try {
            account = open(balance);
            try { account.take(30); } catch (IllegalArgumentException e) { IO.println(e.getMessage()); }
            account = new Account(0);
        } catch (IllegalStateException e) {
            IO.println(e.getMessage() + ", still " + account.balance);
        }
    }
    String word = "first";
    Integer number = -1;
    int[] row = {9};
    for (int i = 0; i < 3; i++) {
        try {
            word = word(i);
            synchronized (this) { IO.print(word.length() + " "); }
            word = "after " + i;
        } catch (IllegalStateException e) {
            IO.println(word);
        }
        try {
            number = number(i);
            try (var lock = new Lock()) { IO.print(number + 1 + " "); }
            number = i;
        } catch (IllegalStateException e) {
            IO.println(number);
        }
        try {
            row = new int[number(i) + 1];
            try { row[i]++; } finally { IO.print(row.length + " "); }
            row = new int[] {i, i};
        } catch (IllegalStateException e) {
            IO.println(Arrays.toString(row));
        }
    }

    int total = 0;
    String last = "none";
    for (String text : "1 2 ? 4 x 6".split(" ")) {
        try {
            synchronized (this) { total += parsed(text); }
            last = text;
            total += 100;
        } catch (IllegalArgumentException e) {
            IO.println(text + ": " + total + " " + last);
        }
    }
    int read = 0;
    double sum = 0;
    for (int i = 0; i < 4; i++) {
        try {
            try (var lock = new Lock()) { sum = sum + parsed(i == 2 ? "?" : "" + i); }
            read = read + 1;
        } catch (RuntimeException e) {
            IO.println(i + " " + read + " " + sum);
        }
    }
    int[] marks = {3, 0, 5};
    int done = 0;
    for (int round = 0; round < 3; round++) {
        try {
            try { done = 60 / marks[round]; } finally { round += 0; }
            done = done + 1;
            marks[round] = marks[round + 1];
        } catch (ArithmeticException | ArrayIndexOutOfBoundsException e) {
            IO.println(round + " " + done + " " + Arrays.toString(marks) + " " + e.getMessage());
        }
    }

    // An object of the method's own is taken apart into its fields
    class Point { int x; String name; }
    for (int n = 1; n < 4; n++) {
        var point = new Point();
        try {
            point.x = 2;
            parsed(n == 1 ? "?" : "1");
            point.x = 7;
            parsed(n == 2 ? "?" : "1");
            point = new Point();
            point.name = "new";
            parsed("?");
        } catch (IllegalArgumentException e) {
            IO.println(point.x + " " + point.name);
        }
    }

    for (int[] numbers : new int[][] {{1}, {1, 3, 4}})
        try { IO.println(left(numbers)); } catch (IllegalStateException e) { IO.println(e.getMessage()); }
    for (int at = 0; at < 3; at++)
        try { IO.println(broken(at)); } catch (IllegalStateException e) { IO.println(e.getMessage()); }
    IO.println(chosen(0) + " " + chosen(1) + " " + chosen(2));
    IO.println(ticks(0) + " " + ticks(1) + " " + ticks(2));

    // Never anything but null
    for (int n = 0; n < 4; n++) IO.print(compared(n) + " ");
    IO.println();
    String name = null;
    int[] none = null;
    for (int i = 0; i < 2; i++) {
        try { IO.println(name.length()); } catch (NullPointerException e) { IO.println("no name " + (name == null)); }
        try { none[i]++; } catch (NullPointerException e) { IO.println("no numbers " + i); }
        try { synchronized (name) { IO.println("locked"); } } catch (NullPointerException e) { IO.println("no lock"); }
    }

    missing();
    IO.println(locked("first", 9));

    // Null and another object are used, one right after the other
    Account nobody = null, somebody = new Account(3);
    try {
        double held = nobody.balance;
        held = somebody.balance;
        IO.println(held);
    } catch (NullPointerException e) {
        IO.println("no account");
    }

    // Set in one handler, seen in the next
    String text = null;
    try {
        for (int i = 0; i < 4; i++) {
            try {
                try {
                    Objects.requireNonNull(null);
                } catch (NullPointerException e) {
                    text = "set";
                    throw e;
                }
            } catch (NullPointerException e) {
                IO.println(text);
            }
            text = null;
            IO.println(text.length());
        }
    } catch (NullPointerException e) {
        IO.println("no text");
    }

    // The last statement of a loop leaves it only by its condition
    String next = null;
    int rounds = 0;
    do {
        rounds++;
        if (rounds == 4) next = "next";
        if (next != null) continue;
    } while (next == null);
    IO.println(rounds + " " + next);
    for (int from : new int[] {5, 6}) {
        String found = null;
        do {
            try { next = found; } finally { found = null; }
            if (++from > 8) break;
            if (found != null) continue;
        } while (found == null);
        IO.println(from + " " + found);
    }
}
