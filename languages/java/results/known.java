// What still differs from Java, one line each: the check fails on a line that no longer does, and
// docs/plan.md (L38) names them all.
class Base { static { order.add("base"); } }
class Derived extends Base { static { order.add("derived"); } }
class Broken { static int value = Integer.parseInt("x"); }
class Overridden { void own() {} }

static List<String> order = new ArrayList<>();

void known(String what, java.util.concurrent.Callable<Object> code) {
    Object result;
    try {
        result = code.call();
    } catch (Throwable e) {
        result = e;
    }
    IO.println(what + ": " + result);
}

void main() {
    known("a map changed while forEach walks it", () -> {
        var map = new HashMap<>(Map.of(1, 1, 2, 2, 3, 3));
        var seen = new ArrayList<Integer>();
        try { map.forEach((k, v) -> { seen.add(k); map.remove(3); map.put(4, 4); }); } catch (ConcurrentModificationException e) {}
        return seen;
    });
    known("a queue changed while it is walked", () -> {
        var queue = new ArrayDeque<>(List.of(1, 2, 3, 4));
        for (var n : queue) if (n == 3) queue.remove(n);
        return queue;
    });
    known("an emoji in split(\"\")", () -> "a😀b".split("").length);
    known("count() runs what it need not", () -> { var seen = new ArrayList<Integer>(); Stream.of(1, 2).peek(seen::add).count(); return seen; });
    known("sorted() runs what is before it at once", () -> { var seen = new ArrayList<Integer>(); Stream.of(2, 1).peek(seen::add).sorted(); return seen; });
    known("a group whose key is null", () -> Stream.of(1).collect(Collectors.groupingBy(x -> (String) null)));
    known("null looked for in List.of", () -> List.of(1).contains(null));
    known("an unchangeable list, by a call that changes nothing", () -> { List.of(1).sort(null); return "sorted"; });
    known("a negative length", () -> { var text = new StringBuilder("ab"); text.setLength(-1); return "set"; });
    known("the words of an empty Optional", () -> Optional.empty().get());
    known("a pattern that groups its exponent", () -> new java.text.DecimalFormat("##0.##E0").format(12345));
    known("a superclass is initialized after its subclass", () -> { new Derived(); return order; });
    known("a failed initializer has no error of its own", () -> Broken.value);
    known("an array takes what is not of its type", () -> { Object[] a = new String[1]; a[0] = 1; return "stored"; });
    known("a null has no explanation", () -> { String s = null; return s.length(); });
    known("an overflow has no message", () -> Math.addExact(Integer.MAX_VALUE, 1));
    known("parseLong's words", () -> Long.parseLong("1L"));
    known("a stream of int can be used twice", () -> { var s = IntStream.of(1, 2); s.sum(); return s.sum(); });
    known("a stream that skips a negative number", () -> Stream.of(1).skip(-1).count());
    known("the first of a stream is null", () -> Stream.of(null, 1).findFirst());
    known("a reduction to null", () -> Stream.of(1, 2).reduce((a, b) -> null));
    known("a priority there is not", () -> { new Thread(() -> {}).setPriority(11); return "set"; });
    known("a sleep of negative length", () -> { Thread.sleep(-1); return "slept"; });
    known("the name of a class of the library", () -> Arrays.asList(1, 2).getClass().getSimpleName());
    known("nine keys in one place of a table", () -> {
        var set = new HashSet<Integer>();
        for (int i = 12; i > 0; i--) set.add(i * 1024);
        return set;
    });
    known("the order of a ConcurrentHashMap", () -> {
        var map = new java.util.concurrent.ConcurrentHashMap<String, Integer>();
        for (var word : "the quick brown fox jumps over the lazy dog".split(" ")) map.merge(word, 1, Integer::sum);
        return map;
    });
    known("a ConcurrentHashMap asked for null", () -> new java.util.concurrent.ConcurrentHashMap<>().get(null));
    known("a seeded nextLong with a bound", () -> new Random(42).nextLong(1000));
    known("no %e in a format", () -> String.format("%e", 1.5));
    known("a format with an argument too few", () -> String.format("%s %s", 1));
    known("another locale's numbers", () -> String.format(Locale.GERMANY, "%,.2f", 1234.5));
    known("another locale's names", () -> java.time.Month.MAY.getDisplayName(java.time.format.TextStyle.FULL, Locale.FRANCE));
    known("the words of a key that comes twice", () -> Stream.of("x", "x").collect(Collectors.toMap(x -> x, String::length)));
    known("one character for two", () -> "ß".toUpperCase());
    known("a date's own form", () -> new Date(0));
    known("the last digit of a logarithm", () -> Math.log(3));
    known("no methods to list", () -> Overridden.class.getDeclaredMethods().length);
    known("printStackTrace without what was suppressed", () -> {
        var e = new Exception("a");
        e.addSuppressed(new Exception("b"));
        var text = new StringWriter();
        e.printStackTrace(new PrintWriter(text));
        return text.toString().contains("Suppressed");
    });
    known("no hexadecimal doubles", () -> Double.parseDouble("0x1p3"));
    known("no daemon threads", () -> { new Thread(() -> {}).setDaemon(true); return "set"; });
    known("no Timer", () -> { new Timer(true); return "made"; });
}
