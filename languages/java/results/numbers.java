// numbers, big-decimal, remainder, sums, long-cache, random
import java.math.BigDecimal;
import java.math.MathContext;

record P(int x) {}

void main() {
    IO.println(4.9e-324 + " " + 2.2250738585072012e-308 + " " + 9007199254740993.0);
    IO.println(1e23 + " " + 2.0e-3 + " " + 0.1f * 3 + " " + 1.17549435E-38f + " " + 8.41e21 + " " + 1.0E16 + " " + -0.0);
    for (String text : "0.1 1e-400 1e400 -.5 0x12 1.7976931348623157e308 123456789012345678901234567890 NaN 1e 1_0".split(" "))
        try {
            IO.println(Double.parseDouble(text) + " " + Float.parseFloat(text));
        } catch (NumberFormatException e) {
            IO.println(e.getMessage());
        }
    for (var text : "1.5 12.345 149.95 0.1 -0.5 9.99 -1.25 95 -0.00951 1E+5".split(" ")) {
        var number = new BigDecimal(text);
        IO.print(number.precision() + " " + number.round(new MathContext(1)) + " " + number.round(new MathContext(3)) + " " + number.add(BigDecimal.TEN, new MathContext(2)) + " ");
    }
    IO.println();
    IO.println(Double.MIN_NORMAL + " " + Math.IEEEremainder(5, 3) + " " + Math.IEEEremainder(-7.5, 2));
    IO.println(Double.parseDouble("0x1.8p1") + " " + 0x1p-1074 + " " + Double.toHexString(0.1) + " " + Double.parseDouble("0." + "3".repeat(900)));
    for (int i = 1; i <= 100; i++) if (Math.cbrt(i * i * i) != i) IO.print("cbrt " + i + " ");
    for (double x : new double[] {1e-10, -0.001, 1, 25, 800, Double.NEGATIVE_INFINITY})
        IO.print(Math.tanh(x) + " " + Math.sinh(x) + " " + Math.expm1(x) + " " + Math.log1p(Math.abs(x)) + " ");
    IO.println(Math.toRadians(30) + " " + Math.toDegrees(0.1) + " " + Math.multiplyHigh(Long.MIN_VALUE, 3) + " " + new BigDecimal("1").toBigInteger().flipBit(70).flipBit(0));
    double[][] divided = {{5.5, 0.1}, {5, 0}, {5.5, Double.POSITIVE_INFINITY}, {-7.5, 2}, {1e300, 7}, {-6, 3}, {4.9e-324, 1.5}};
    for (var pair : divided) IO.print(pair[0] % pair[1] + " " + (float) pair[0] % (float) pair[1] + " ");
    IO.println(5.5 % 0.1 + " " + 1e17f % 2f);
    IO.println(DoubleStream.of(0.1, 0.2, 0.3).sum() + " " + DoubleStream.of(0.1, 0.2, 0.3).average() + " "
        + Stream.of(1.1, 2.2, 3.3).collect(Collectors.averagingDouble(x -> x)) + " "
        + Stream.of(0.7, 0.1, 0.3).mapToDouble(x -> x).summaryStatistics() + " " + DoubleStream.of(1e308, 1e308).sum());
    Long a = 127L, b = 127L, c = 128L, d = 128L;
    IO.println((a == b) + " " + (c == d) + " " + c.equals(d));

    var r = new Random(42);
    IO.println(r.nextInt() + " " + r.nextInt(100) + " " + r.nextInt(16) + " " + r.nextInt(1, 7));
    IO.println(r.nextDouble() + " " + r.nextFloat() + " " + r.nextBoolean() + " " + r.nextGaussian() + " " + r.nextInt(-2000000000, 2000000000));
    IO.println(r.ints(4, 0, 10).boxed().toList());
    var list = new ArrayList<>(List.of(1, 2, 3, 4, 5, 6, 7, 8));
    Collections.shuffle(list, new Random(7));
    IO.println(list);
}
