// How much of everything for more guests? The third amount is no whole number.
int scaled(String amount, int guests) {
    try {
        return Integer.parseInt(amount) * guests;
    } finally {
        IO.println("read " + amount);
    }
}

void main() {
    IO.println(scaled("2", 6) + " eggs");
    IO.println(scaled("150", 6) + " g of flour");
    IO.println(scaled("1/2", 6) + " cups of milk");
}
