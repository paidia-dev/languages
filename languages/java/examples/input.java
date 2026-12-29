// The steps of a week, one day a line. The argument is the goal of a day.
void main(String[] args) {
    int goal = args.length > 0 ? Integer.parseInt(args[0]) : 8000;
    int day = 0, sum = 0, reached = 0;

    for (var line = IO.readln(); line != null; line = IO.readln()) {
        int steps = Integer.parseInt(line.trim());
        day++;
        sum += steps;
        if (steps >= goal) reached++;
        IO.println("day %d %6d %s%s".formatted(day, steps, "▪".repeat(steps / 1000), steps >= goal ? " ✓" : ""));
    }
    if (day > 0) IO.println("%d of %d days, %d steps on average".formatted(reached, day, sum / day));
}
