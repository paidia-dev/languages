record Word(String text, int length) {
    Word(String text) {
        this(text, text.length());
    }
}

void main() {
    var text = """
            the quick brown fox jumps
            over the lazy dog
            """;

    var words = Stream.of(text.split("\\s+")).distinct().map(Word::new).toList();

    var byLength = words.stream()
            .collect(Collectors.groupingBy(
                    Word::length,
                    TreeMap::new,
                    Collectors.mapping(Word::text, Collectors.joining(", "))));
    byLength.forEach((length, list) -> IO.println(length + ": " + list));

    var longest = words.stream().max(Comparator.comparing(Word::length));
    IO.println(longest.map(Word::text).orElse("none"));
}
