// Which way to the airport? Each one has its own price, and its own trouble.
sealed interface Way permits Train, Taxi, Bike {}

record Train(double ticket, int changes) implements Way {}
record Taxi(double perKm) implements Way {}
record Bike() implements Way {}

final double KM = 18;

// The switch takes each record apart. It needs no default: javac knows all the ways,
// and refuses the program if you add one and forget it here.
double price(Way way, int people) {
    return switch (way) {
        case Train(var ticket, _) -> ticket * people;
        case Taxi(var perKm) -> (4 + perKm * KM) * Math.ceilDiv(people, 4);
        case Bike() -> 0;
    };
}

int minutes(Way way) {
    return switch (way) {
        case Train(_, var changes) when changes == 0 -> 25;
        case Train(_, var changes) -> 25 + 12 * changes;
        case Taxi _ -> 30;
        case Bike _ -> (int) (KM / 16 * 60);
    };
}

void main() {
    for (var people : List.of(1, 5)) {
        IO.println(people == 1 ? "Alone:" : people + " people:");
        for (var way : List.of(new Train(4.5, 1), new Taxi(2.2), new Bike())) {
            var name = way.getClass().getSimpleName();
            IO.println("  %-6s%6.2f € %3d min".formatted(name, price(way, people), minutes(way)));
        }
    }
}
