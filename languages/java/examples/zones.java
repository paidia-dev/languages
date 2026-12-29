// How hard was the training? The heart's beats per minute, one reading a minute, by zone.
enum Zone { EASY, STEADY, HARD, LIMIT }

Zone zone(int pulse, int age) {
    // A rule of thumb: the fastest that a heart beats is 220 less one's age.
    int percent = 100 * pulse / (220 - age);
    return percent < 60 ? Zone.EASY : percent < 75 ? Zone.STEADY : percent < 90 ? Zone.HARD : Zone.LIMIT;
}

void main() {
    var pulse = List.of(88, 97, 109, 118, 126, 131, 138, 143, 149, 156, 163, 171, 174,
                        168, 152, 139, 128, 119, 124, 135, 147, 158, 166, 173, 142, 121, 104);
    int age = 30;

    var minutes = pulse.stream()
        .collect(Collectors.groupingBy(beats -> zone(beats, age), TreeMap::new, Collectors.counting()));

    minutes.forEach((zone, n) ->
        IO.println("%-7s%s %d min".formatted(zone, "█".repeat(n.intValue()), n)));

    var numbers = pulse.stream().mapToInt(Integer::intValue).summaryStatistics();
    IO.println("%nFrom %d to %d, %.0f on average".formatted(
        numbers.getMin(), numbers.getMax(), numbers.getAverage()));
}
