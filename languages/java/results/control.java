// catch-values, try-blocks, null-values, locals, phis: what is left after an exception, and where a `try` ends
int balance = 100;

void check(int left) {
    if (left < 0) throw new IllegalStateException("not enough");
}

int next(int[] count) {
    if (++count[0] > 3) throw new IllegalStateException("end");
    return count[0];
}

class Door implements AutoCloseable {
    final String name;
    Door(String name) { this.name = name; IO.println("open " + name); }
    public void close() { IO.println("close " + name); }
}

int buy(int price) {
    int left = balance;
    try {
        check(left - price);
        left = left - price;
    } catch (IllegalStateException e) {
        IO.println(e.getMessage() + ", still " + left);
    }
    return left;
}

int summed(String[] texts) {
    int sum = 0, read = 0;
    for (var text : texts) {
        try {
            int number = Integer.parseInt(text);
            sum += number;
            read = read + 1;
        } catch (NumberFormatException e) {
            IO.println(text + " after " + read + " numbers, " + sum);
        }
    }
    return sum;
}

/** Grows an array that begins as null. */
int[] grown(int[] sizes) {
    int[] best = null;
    for (int size : sizes) if (best == null || best.length < size) best = new int[size];
    return best;
}

void main() throws Exception {
    IO.println(buy(30) + " " + buy(120));
    IO.println(summed("1 2 x 4 y 6".split(" ")));
    int year = 2024;
    try {
        year = year + 1;
        java.time.LocalDate.of(year, 2, 29);
        year = year + 1;
    } catch (java.time.DateTimeException e) {
        IO.println(year);
    }
    int size = 0;
    int[] squares = new int[3];
    try {
        while (true) {
            squares[size] = size * size;
            size = size + 1;
        }
    } catch (ArrayIndexOutOfBoundsException e) {
        IO.println(size + " " + Arrays.toString(squares));
    }

    var count = new int[1];
    try (var a = new Door("a"); var b = new Door("b")) {
        while (true) IO.println(next(count));
    } catch (IllegalStateException e) {
        IO.println("caught " + e.getMessage());
    }
    var words = List.of("one", "two").iterator();
    try {
        for (;;) IO.println(words.next());
    } catch (NoSuchElementException e) {
        IO.println("no more");
    } finally {
        IO.println("done");
    }
    var clock = new Thread(() -> {
        try {
            while (true) Thread.sleep(1000);
        } catch (InterruptedException e) {
            IO.println("stopped");
        } finally {
            IO.println("ended");
        }
    });
    clock.start();
    Thread.sleep(20);
    clock.interrupt();
    clock.join();
    for (int round = 0; round < 3;) {
        try {
            try {
                if (round == 1) throw new RuntimeException("one");
                for (;;) next(count);
            } finally {
                round++;
                IO.println("round " + round);
            }
        } catch (RuntimeException e) {
            IO.println(e.getMessage());
        }
    }

    IO.println(grown(new int[] {2, 5, 3}).length);
    int[] none = null;
    int longer = 0;
    for (int i = 0; i < 5; i++) if (none == null || none.length < i) longer++;
    IO.println(longer);
    String nothing = null;
    try { IO.println(none[0]); } catch (NullPointerException e) { IO.println("no array"); }
    try { IO.println(nothing.length()); } catch (NullPointerException e) { IO.println("no text"); }
}
