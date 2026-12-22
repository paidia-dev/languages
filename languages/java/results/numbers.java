// numbers, long-cache, random
record P(int x) {}

void main() {
    IO.println(4.9e-324 + " " + 0x1.8p1 + " " + 0x1p-1074 + " " + 2.2250738585072012e-308 + " " + 9007199254740993.0);
    IO.println(1e23 + " " + 2.0e-3 + " " + 0.1f * 3 + " " + 1.17549435E-38f + " " + 8.41e21 + " " + 1.0E16 + " " + -0.0);
    for (String text : "0.1 1e-400 1e400 -.5 0x1.fffffffffffff8p0 1.7976931348623157e308 123456789012345678901234567890 NaN 1e 1_0".split(" "))
        try {
            IO.println(Double.parseDouble(text) + " " + Float.parseFloat(text));
        } catch (NumberFormatException e) {
            IO.println(e.getMessage());
        }
    IO.println(Double.MIN_NORMAL + " " + Math.IEEEremainder(5, 3) + " " + Math.IEEEremainder(-7.5, 2));
    Long a = 127L, b = 127L, c = 128L, d = 128L;
    IO.println((a == b) + " " + (c == d) + " " + c.equals(d));

    var r = new Random(42);
    IO.println(r.nextInt() + " " + r.nextInt(100) + " " + r.nextInt(16) + " " + r.nextInt(1, 7) + " " + r.nextLong(1000) + " " + r.nextLong(-5, 5));
    IO.println(r.nextDouble() + " " + r.nextFloat() + " " + r.nextBoolean() + " " + r.nextGaussian() + " " + r.nextInt(-2000000000, 2000000000));
    IO.println(r.ints(4, 0, 10).boxed().toList());
    var list = new ArrayList<>(List.of(1, 2, 3, 4, 5, 6, 7, 8));
    Collections.shuffle(list, new Random(7));
    IO.println(list);
}
