// Your code: Check runs the exercise's tests on it.
// In a knockout the loser of each match goes home. How many matches until one is left?
int matches(int players) {
    return Math.max(0, players - 1);
}

void main() {
    IO.println(matches(8));
}
