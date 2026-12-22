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
    known("an emoji in split(\"\")", () -> "a😀b".split("").length);
    known("count() runs what it need not", () -> { var seen = new ArrayList<Integer>(); Stream.of(1, 2).peek(seen::add).count(); return seen; });
    known("sorted() runs what is before it at once", () -> { var seen = new ArrayList<Integer>(); Stream.of(2, 1).peek(seen::add).sorted(); return seen; });
    known("a negative length", () -> { var text = new StringBuilder("ab"); text.setLength(-1); return "set"; });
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
    known("the order of a ConcurrentHashMap", () -> {
        var map = new java.util.concurrent.ConcurrentHashMap<String, Integer>();
        for (var word : "the quick brown fox jumps over the lazy dog".split(" ")) map.merge(word, 1, Integer::sum);
        return map;
    });
    known("a seeded nextLong with a bound", () -> new Random(42).nextLong(1000));
    known("no %e in a format", () -> String.format("%e", 1.5));
    known("a format with an argument too few", () -> String.format("%s %s", 1));
    known("another locale's numbers", () -> String.format(Locale.GERMANY, "%,.2f", 1234.5));
    known("another locale's names", () -> java.time.Month.MAY.getDisplayName(java.time.format.TextStyle.FULL, Locale.FRANCE));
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
    known("no daemon threads", () -> { new Thread(() -> {}).setDaemon(true); return "set"; });
    known("no Timer", () -> { new Timer(true); return "made"; });
}
