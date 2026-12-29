// The bill of a dinner, shared by three. A division of a `double` is a `double`:
// javac asks what should become of the cents before it fits into an `int`.
void main() {
    double bill = 86.40;
    int people = 3;

    int each = bill / people;
    IO.println("Everybody pays " + each + " euros.");
}
