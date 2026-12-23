// Your code: Check runs the exercise's tests on it.
int total(int... numbers) {
    int sum = 0;
    for (int number : numbers) sum += number;
    return sum;
}

void main() {
    IO.println(total(1, 2, 3));
}
