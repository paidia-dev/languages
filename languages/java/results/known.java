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
    known("a superclass is initialized after its subclass", () -> { new Derived(); return order; });
    known("a failed initializer has no error of its own", () -> Broken.value);
    known("an array takes what is not of its type", () -> { Object[] a = new String[1]; a[0] = 1; return "stored"; });
    known("a null has no explanation", () -> { String s = null; return s.length(); });
    known("an overflow has no message", () -> Math.addExact(Integer.MAX_VALUE, 1));
    known("parseLong's words", () -> Long.parseLong("1L"));
    known("a stream of int can be used twice", () -> { var s = IntStream.of(1, 2); s.sum(); return s.sum(); });
    known("nine keys in one place of a table", () -> {
        var set = new HashSet<Integer>();
        for (int i = 12; i > 0; i--) set.add(i * 1024);
        return set;
    });
    known("a ConcurrentHashMap that has grown", () -> {
        Map<Integer, Integer> map = new java.util.concurrent.ConcurrentHashMap<>();
        for (int i = 0; i < 30; i++) map.put(i * 16, i);
        return map.keySet();
    });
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
    known("no Timer", () -> { new Timer(true); return "made"; });
}
