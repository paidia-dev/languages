int parse(String text) {
    try {
        return Integer.parseInt(text);
    } finally {
        IO.println("read " + text);
    }
}

void main() {
    IO.println(parse("42") / 2);
    IO.println(parse("forty"));
}
