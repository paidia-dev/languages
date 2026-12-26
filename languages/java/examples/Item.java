record Item(String name, int count, double price) {
    double worth() {
        return count * price;
    }
}
