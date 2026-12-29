// When are you 10,000 days old? A birthday that most people miss.
void main() {
    var born = LocalDate.of(2001, 4, 23); // or yours
    var today = LocalDate.of(2026, 12, 30);

    var days = ChronoUnit.DAYS.between(born, today);
    IO.println("Today you are %,d days old.%n".formatted(days));

    var feasts = new TreeMap<LocalDate, String>();
    for (int n = 5_000; n <= 30_000; n += 5_000) {
        feasts.put(born.plusDays(n), "%,d days".formatted(n));
    }
    feasts.put(born.plusWeeks(1_000), "1,000 weeks");
    feasts.put(born.plusMonths(500), "500 months");
    feasts.put(born.atStartOfDay().plusSeconds(1_000_000_000).toLocalDate(), "a billion seconds");

    feasts.forEach((day, feast) ->
        IO.println("%s %s  %s".formatted(day.isBefore(today) ? "·" : "★", day, feast)));
}
