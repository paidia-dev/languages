// collections, streams: what crosses between TeaVM's classes and OpenJDK's
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;

enum Day { MON, TUE, WED }

record Pair(String name, int count) {}

void attempt(String name, java.util.concurrent.Callable<Object> code) {
    try {
        IO.println(name + ": " + code.call());
    } catch (Exception e) {
        IO.println(name + ": " + e.getClass().getName());
    }
}

void main() {
    var tree = new TreeMap<>(Map.of("b", 2, "a", 1, "d", 4, "c", 3));
    var concurrent = new ConcurrentHashMap<>(tree);
    IO.println(concurrent.equals(tree) + " " + tree.equals(concurrent) + " " + (concurrent.hashCode() == tree.hashCode()) + " "
        + new TreeMap<>(concurrent) + " " + new TreeSet<>(concurrent.keySet()) + " " + concurrent.values().stream().mapToInt(n -> n).sum());
    tree.keySet().removeAll(concurrent.keySet());
    concurrent.keySet().retainAll(List.of("a", "d", "x"));
    concurrent.putAll(Collections.unmodifiableMap(new LinkedHashMap<>(Map.of("e", 5))));
    IO.println(tree + " " + new TreeMap<>(concurrent) + " " + concurrent.entrySet().containsAll(Map.of("a", 1).entrySet()));

    for (var numbers : List.<Collection<Integer>>of(List.of(3, 1, 2), Arrays.asList(3, 1, 2), new LinkedList<>(List.of(3, 1, 2)), new ArrayDeque<>(List.of(3, 1, 2)),
            new ArrayBlockingQueue<>(9, true, List.of(3, 1, 2)), new ArrayList<>(Set.of(3)).reversed(), new CopyOnWriteArrayList<>(List.of(3, 1, 2)),
            Collections.unmodifiableCollection(new Vector<>(List.of(3, 1, 2))), Collections.synchronizedList(new ArrayList<>(List.of(3, 1, 2))), new ArrayList<>(List.of(9, 3, 1, 2)).subList(1, 4))) {
        IO.println(numbers + " " + numbers.stream().sorted().toList() + " " + numbers.parallelStream().map(n -> n * 2).collect(Collectors.toCollection(ArrayDeque::new))
            + " " + new PriorityQueue<>(numbers) + " " + List.copyOf(numbers).equals(List.of(3, 1, 2)) + " " + List.of(3, 1, 2).equals(numbers) + " " + numbers.equals(List.of(3, 1, 2))
            + " " + Arrays.toString(numbers.toArray(new Integer[4])) + " " + Collections.max(numbers) + " " + String.join("-", numbers.stream().map(String::valueOf).toList()));
        attempt("added", () -> { numbers.add(4); return numbers; });
        attempt("added to while walked", () -> { for (var n : numbers) if (n == 3 && numbers.size() < 9) numbers.add(5); return numbers.size() > 2; });
    }

    var words = List.of("kiwi", "fig", "pear", "plum", "apple", "date");
    IO.println(words.stream().collect(Collectors.groupingBy(String::length, TreeMap::new, Collectors.mapping(Function.identity(), Collectors.joining("+", "<", ">")))));
    IO.println(words.stream().collect(Collectors.partitioningBy(w -> w.length() > 4, Collectors.toCollection(TreeSet::new))));
    IO.println(words.stream().collect(Collectors.toMap(w -> w.charAt(0), w -> 1, Integer::sum, LinkedHashMap::new)));
    IO.println(words.stream().collect(Collectors.teeing(Collectors.counting(), Collectors.averagingInt(String::length), (n, average) -> n + " of " + average)));
    IO.println(new TreeMap<>(words.stream().collect(Collectors.groupingByConcurrent(w -> w.charAt(1), Collectors.flatMapping(w -> w.chars().boxed(), Collectors.reducing(0, Integer::sum))))));
    IO.println(words.stream().map(w -> new Pair(w, w.length())).sorted(Comparator.comparingInt(Pair::count).reversed().thenComparing(Pair::name)).limit(3).toList());
    IO.println(words.stream().mapToInt(String::length).boxed().collect(Collectors.summarizingInt(n -> n)) + " " + Stream.of(1, 2, 3, 4).takeWhile(n -> n < 3).collect(Collectors.toUnmodifiableSet()).equals(Set.of(2, 1)));
    var days = new EnumMap<Day, List<String>>(Day.class);
    for (var day : EnumSet.complementOf(EnumSet.of(Day.TUE))) days.computeIfAbsent(day, d -> new LinkedList<>()).add(day.name().toLowerCase());
    IO.println(days + " " + days.keySet().equals(EnumSet.of(Day.WED, Day.MON)) + " " + new HashMap<>(days).equals(days) + " " + EnumSet.copyOf(days.keySet()));
    var bits = new BitSet();
    for (int prime : new int[] {2, 3, 5, 7, 70}) bits.set(prime);
    IO.println(bits + " " + bits.stream().boxed().collect(Collectors.toCollection(TreeSet::new)).descendingSet() + " " + Collections.list(new StringTokenizer("a b c")).reversed());
    attempt("an unchangeable view", () -> Collections.unmodifiableMap(concurrent).remove("a"));
    attempt("nothing in a stream's list", () -> Stream.of(1, null).toList().contains(null));
    attempt("nothing in a copy", () -> List.copyOf(Arrays.asList(1, null)));
}
