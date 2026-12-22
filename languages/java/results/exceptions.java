// exceptions, messages, unused, division
class Animal {}
class Dog extends Animal { Dog friend; }
class Cat extends Animal implements Runnable, Cloneable { public void run() {} }

void attempt(String name, java.util.concurrent.Callable<Object> code) {
    try {
        IO.println(name + ": " + code.call());
    } catch (Exception e) {
        IO.println(name + ": " + e);
    }
}

/** A `try` in a loop that goes on after it. */
Set<String> words(Iterator<String> left) {
    var seen = new LinkedHashSet<String>();
    while (left.hasNext()) {
        try {
            String word;
            boolean isLong;
            if (seen.isEmpty()) { word = left.next(); isLong = false; } else { word = left.next(); isLong = word.length() > 3; }
            if (!seen.add(word) || word == null) continue;
            if (isLong && seen.contains("a")) IO.println("long " + word);
            for (var c : word.toCharArray()) {
                if (c == 'x') continue;
                if (c == '!') throw new IllegalStateException(word);
            }
        } catch (IllegalStateException e) {
            IO.println("caught " + e.getMessage());
        }
    }
    return seen;
}

void main() {
    final int zero = 0;
    attempt("constant", () -> 10 / 0);
    attempt("constant long", () -> 10L % 0);
    int least = Integer.MIN_VALUE, minus = -1;
    IO.println(Integer.MIN_VALUE / -1 + " " + Integer.MIN_VALUE % -1 + " " + Long.MIN_VALUE / -1 + " " + least / minus + " " + least % minus);
    attempt("long", () -> 7 % 0L);
    attempt("final", () -> 5 % zero);
    attempt("variable", () -> 1 / Integer.parseInt("0"));
    attempt("read", () -> { int[] a = new int[3]; return a[5]; });
    attempt("write", () -> { int[] a = new int[3]; a[-1] = 2; return a; });
    attempt("unused cast", () -> { Animal animal = new Cat(); Dog dog = (Dog) animal; return "no exception"; });
    attempt("unused read", () -> { int[] a = new int[3]; int x = a[5]; return "no exception"; });
    attempt("unused reads of null", () -> {
        int[] a = null;
        Dog dog = null;
        int thrown = 0;
        try { int n = a.length; } catch (NullPointerException e) { thrown++; }
        try { int x = a[0]; } catch (NullPointerException e) { thrown++; }
        try { Dog friend = dog.friend; } catch (NullPointerException e) { thrown++; }
        return thrown;
    });
    attempt("cast", () -> { Object text = "a"; return (Integer) text; });
    attempt("cast of an array", () -> { Object text = "a"; return ((int[]) text).length; });
    attempt("cast between arrays", () -> { Object numbers = new int[1]; return ((long[]) numbers).length; });
    attempt("cast of a row", () -> { Object row = new String[] {"a"}; return ((Integer[]) row).length; });
    attempt("words", () -> words(List.of("a", "b!", "word", "a", "x").iterator()));

    attempt("charAt", () -> "abc".charAt(5));
    attempt("substring", () -> "abc".substring(2, 1));
    attempt("substring past the end", () -> "abc".substring(7));
    attempt("substring of nothing", () -> "abc".substring(7, 7));
    attempt("builder", () -> new StringBuilder("ab").charAt(2));
    attempt("delete", () -> new StringBuilder("ab").deleteCharAt(4));
    attempt("list", () -> new ArrayList<>(List.of(1)).get(3));
    attempt("add", () -> { new ArrayList<>(List.of(1)).add(5, 2); return ""; });
    attempt("linked list", () -> new LinkedList<>(List.of(1)).get(3));
    attempt("parseInt", () -> Integer.parseInt("12a"));
    attempt("parseInt of nothing", () -> Integer.parseInt(""));
    attempt("parseInt of too much", () -> Integer.parseInt("99999999999"));
    attempt("parseInt of null", () -> Integer.parseInt(null));
    attempt("parseDouble", () -> Double.parseDouble("1,5"));
    attempt("valueOf", () -> Integer.valueOf("1.5"));
    assert zero == 1 : "Java checks no assertion unless told to";
}
