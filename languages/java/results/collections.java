// collections, hash-codes, streams, enum; OpenJDK's collections
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.concurrent.ConcurrentHashMap;

record Point(int x, String name) {}

enum Color { RED, GREEN, BLUE }

/** An iterator without `remove`. */
class Countdown implements Iterator<Integer> {
    int left = 3;
    public boolean hasNext() { return left > 0; }
    public Integer next() { return left--; }
}

void attempt(String name, java.util.concurrent.Callable<Object> code) {
    try {
        IO.println(name + ": " + code.call());
    } catch (Exception e) {
        IO.println(name + ": " + e);
    }
}

void main() {
    var words = "the quick brown fox jumps over the lazy dog and runs away from the zebra Aa BB C#".split(" ");
    var counts = new HashMap<String, Integer>();
    for (var word : words) counts.merge(word, 1, Integer::sum);
    IO.println(counts);
    IO.println(new HashSet<>(List.of(words).subList(3, 12)) + " " + new HashMap<>(counts).keySet());
    IO.println(Stream.of(words).distinct().collect(Collectors.groupingBy(String::length)));
    var numbers = new HashSet<Object>();
    for (int i = 0; i < 40; i++) numbers.add(i * 1000003);
    numbers.removeIf(n -> (Integer) n % 5 == 0);
    Collections.addAll(numbers, 2.5, 'c', 100000L, true, null);
    IO.println(numbers);
    IO.println(Stream.of(16, 0, 48, 32, 17, 1, 16).collect(Collectors.groupingBy(n -> n, Collectors.counting())));
    IO.println(Stream.of(16, 0, 48, 32, 17, 1).collect(Collectors.toMap(n -> n, n -> 1)));
    var linked = new LinkedHashMap<>(counts);
    linked.remove("the");
    IO.println(linked.get("quick") + " " + linked.containsKey("the") + " " + linked.getOrDefault("cat", -1));
    var points = new HashMap<Point, String>();
    for (var name : List.of("a", "b", "c", "d")) points.put(new Point(name.charAt(0) % 3, name), name);
    IO.println(points);
    IO.println(new Point(7, "z").hashCode() + " " + new BigInteger("-123456789012345678901234567890").hashCode()
        + " " + new BigDecimal("12.50").hashCode() + " " + new BigDecimal("12.5").hashCode());
    var concurrent = new ConcurrentHashMap<String, Integer>();
    for (int i = 0; i < 11; i++) concurrent.put("key" + i * 7, i);
    concurrent.merge("key7", 1, Integer::sum);
    IO.println(new TreeMap<>(concurrent));
    attempt("null value", () -> concurrent.put("a", null));
    attempt("null key", () -> concurrent.putIfAbsent(null, 1));
    attempt("changed inside", () -> counts.computeIfAbsent("new", w -> counts.put("newer", 1)));

    IO.println(Optional.of(1) + " " + Optional.empty() + " " + OptionalInt.of(2) + " " + OptionalDouble.empty());
    IO.println(IntStream.range(0, 10).summaryStatistics() + " " + DoubleStream.of(1, 2.5).summaryStatistics());
    attempt("twice", () -> {
        var s = Stream.of(3, 1, 2);
        IO.println(s.sorted().map(x -> x * 2).count());
        return s.toList();
    });
    attempt("counted", () -> {
        var s = Stream.of(3, 1, 2).filter(x -> x > 1);
        IO.println(s.count());
        s.forEach(IO::println);
        return "";
    });
    IO.println(Stream.concat(Stream.of(1), Stream.of(2, 3)).skip(1).limit(5).sorted(Comparator.reverseOrder()).toList());

    for (var it = new Countdown(); it.hasNext();) IO.print(it.next() + " ");
    IO.println();
    attempt("remove", () -> { new Countdown().remove(); return ""; });
    attempt("past the end", () -> new ArrayList<>().iterator().next());
    for (var list : List.of(new ArrayList<>(List.of(1, 2, 3, 4)), new LinkedList<>(List.of(1, 2, 3, 4)))) {
        attempt("the last but one removed", () -> { for (var n : list) if (n == 3) list.remove(n); return list; });
        attempt("the second removed", () -> { for (var n : list) if (n == 2) list.remove(n); return list; });
        attempt("one added", () -> { for (var n : list) list.add(n); return list; });
        attempt("removed in forEach", () -> { list.forEach(n -> { if (n == 1) list.remove(n); }); return list; });
        attempt("by its iterator", () -> {
            for (var it = list.listIterator(); it.hasNext();) {
                int n = it.next();
                if (n % 2 == 0) it.remove(); else { it.set(n * 10); it.add(n); }
            }
            return list;
        });
        attempt("removeIf", () -> { list.removeIf(n -> n > 5); return list; });
    }
    for (int size : new int[] {1, 3, 13})
        for (int at = 0; at < size; at += 2) {
            int step = at;
            attempt("a map of " + size + " changed at " + at, () -> {
                var map = new HashMap<Integer, Integer>();
                for (int i = 0; i < size; i++) map.put(i * 7, i);
                int i = 0;
                for (var key : map.keySet()) if (i++ == step) map.remove(key);
                return map;
            });
        }
    for (int at = 0; at < 3; at++) {
        int step = at;
        attempt("a Vector sorted at " + at, () -> {
            var few = new Vector<>(List.of(3, 1, 2));
            int i = 0;
            for (var n : few) if (i++ == step) few.sort(null);
            return few;
        });
    }
    var left = new ArrayDeque<>(List.of(1, 2, 3, 4));
    left.addFirst(0);
    attempt("a deque changed", () -> { for (var n : left) if (n == 1) left.remove(n); return left; });
    attempt("from its end", () -> { for (var it = left.descendingIterator(); it.hasNext();) if (it.next() % 2 == 0) it.remove(); return left; });
    attempt("null in a deque", () -> left.offer(null));
    var urgent = new PriorityQueue<>(Comparator.<String>comparingInt(String::length).thenComparing(Comparator.reverseOrder()));
    urgent.addAll(List.of("pear", "fig", "banana", "kiwi", "date", "apple"));
    attempt("a priority queue changed", () -> { for (var text : urgent) if (text.equals("kiwi")) urgent.remove(text); return urgent; });
    attempt("by its iterator", () -> { for (var it = urgent.iterator(); it.hasNext();) if (it.next().length() == 4) it.remove(); return urgent; });
    while (!urgent.isEmpty()) IO.print(urgent.poll() + " ");
    IO.println();
    var tree = new TreeMap<Integer, String>();
    for (int i = 0; i < 40; i++) tree.put(i * 17 % 41, "v" + i);
    for (int i = 0; i < 40; i += 3) tree.remove(i);
    IO.println(tree.floorKey(9) + " " + tree.ceilingEntry(12) + " " + tree.lowerKey(1) + " " + tree.headMap(8, true) + " " + tree.descendingMap().subMap(31, 25) + " " + tree.lastEntry());
    tree.subMap(10, 20).clear();
    tree.pollFirstEntry();
    IO.println(tree + " " + tree.reversed().firstKey() + " " + tree.sequencedKeySet().reversed());
    attempt("outside a view", () -> tree.headMap(5).put(6, "x"));
    attempt("an entry of a view", () -> tree.firstEntry().setValue("x"));
    attempt("a map changed", () -> { for (var key : tree.keySet()) if (key == 4) tree.put(100, "x"); return tree; });
    attempt("a value replaced", () -> { for (var entry : tree.entrySet()) if (entry.getKey() > 30) entry.setValue("-"); return tree; });
    attempt("null in a tree", () -> { try { return new TreeSet<Integer>().add(null); } catch (NullPointerException e) { return "refused"; } });
    attempt("no order", () -> new TreeSet<Object>().add(new Object()));
    IO.println(new TreeSet<>(tree.keySet()).descendingSet().tailSet(30, false) + " " + new ArrayList<>(List.of(1, 2, 3)).reversed());

    IO.println(List.of(1).equals(Arrays.asList(1)) + " " + Set.of(1, 2).hashCode() + " " + Map.of("a", 1).equals(tree));
    attempt("null in a list", () -> List.of(1).contains(null));
    attempt("nothing found", () -> Optional.empty().get());
    attempt("a key twice", () -> Stream.of("x", "x").collect(Collectors.toMap(x -> x, String::length)));
    IO.println(new StringJoiner(", ", "{", "}").add("a").add("b") + " " + new StringJoiner("-").setEmptyValue("none"));
    String nothing = null;
    attempt("a list of null", () -> List.of(nothing));
    IO.println(Color.BLUE.compareTo(Color.RED) + " " + Color.valueOf("RED"));
    attempt("no constant", () -> Color.valueOf("PINK"));
}
