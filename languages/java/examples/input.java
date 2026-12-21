// Reads numbers, one a line; the arguments are the program's own.
void main(String[] args) {
    var sum = 0;
    for (var line = IO.readln(); line != null; line = IO.readln()) {
        sum += Integer.parseInt(line.trim());
    }
    IO.println("arguments: " + String.join(" ", args));
    IO.println("sum: " + sum);
}
