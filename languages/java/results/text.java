// format, decimal-format, split, characters, text, escapes, locale, time-zone, version, class-names
import java.math.BigDecimal;
import java.math.BigInteger;
import java.text.DecimalFormat;

void f(String format, Object... args) {
    try {
        IO.println(format + " " + String.format(format, args));
    } catch (Exception e) {
        IO.println(format + " " + e);
    }
}

void main() {
    f("%.2f %.2f %.2f %.0f %.0f %.1f", 0.125, 1.005, 2.675f, 0.5, 2.5, 0.35);
    f("%f %f %.20f %f", 1e20, 1.0 / 3, 0.1, 1e-10);
    f("%5.1f|%-8.3f|%08.3f|%+.2f|%,.2f|%(.1f", Double.NaN, 3.14159, -3.14159, 2.0, 1234567.891, -5.5);
    f("%f %f %.3f", Double.POSITIVE_INFINITY, -0.0, new BigDecimal("1234.56789"));
    f("%d %,d %05d %+d %x %X %o", Long.MIN_VALUE, -1234567, -42, 5, -1, 48879, 8);
    f("%d %x %,d", new BigInteger("123456789012345678901234567890"), new BigInteger("255"), new BigInteger("-9876543210"));
    f("%d %s %x %c %.0s|%.2s|%5s|%-5s|", null, null, null, null, "abc", "abc", "ab", "ab");
    f("%2$s %1$s %<S %3$c%%", "a", "b", 'c');
    f("%d", "a");
    f("%f", 1);
    f("%q", 1);
    for (var pattern : List.of("0.00", "#,##0.0", "0.###", "0", "00.0%", "0.00E0", "#.##", "#", "#,###.##", ".00", "$#,##0.00;($#,##0.00)"))
        for (double value : new double[] {0.125, 1.005, 2.5, 0.35, 1234567.895, -0.001, 0})
            IO.print(new DecimalFormat(pattern).format(value) + " ");
    IO.println();
    for (var mode : java.math.RoundingMode.values()) {
        IO.print(mode);
        for (var pattern : List.of("0.00", "#.00", "0.0%"))
            for (double value : new double[] {19.99, 0.29, 0.07, -0.07, 1.005, 0.125, -0.5, 0.0015, 2}) {
                var format = new DecimalFormat(pattern);
                format.setRoundingMode(mode);
                try { IO.print(" " + format.format(value)); } catch (ArithmeticException e) { IO.print(" !"); }
            }
        IO.println();
    }
    var percent = java.text.NumberFormat.getPercentInstance();
    for (double value : new double[] {0.995, 0.015, 0.005, 0.285, 0.5}) IO.print(percent.format(value) + " ");
    IO.println();

    IO.println(java.text.NumberFormat.getCurrencyInstance().format(1234.5) + " " + Locale.getDefault());
    for (var pattern : List.of("", "(?=[A-Z])", "b*", ",", "\\s+"))
        for (var text : List.of("abc", "HelloWorld", ",a,,b,,", " a b", "")) IO.print(Arrays.toString(text.split(pattern)) + " ");
    IO.println();

    var block = """
          two more
        a line \
        goes on,\tthen spaces:   \s

            \"""quotes\"""
        """;
    IO.println(block.replace(' ', '.') + """
        no line at its end""");
    for (var text : List.of("  a\n    b\n", "\t\ta\r\n\t b  \r c", "a\n  ", "", "   ")) IO.print(text.stripIndent().replace("\n", "/") + "|" + text.lines().toList() + " ");
    var built = new StringBuilder("one two");
    built.setLength(3);
    built.setLength(5);
    IO.println(built.append('!').insert(0, 2.5).length() + " " + built.indexOf("e", -4) + " " + built.toString().replace('\0', '_'));
    IO.println("\033[1mbold\0end \1011 \4777".length() + " \101\60\7" + "\\1012".translateEscapes());
    IO.println("tab\t|\u0001|\177|\u0085|" + "\0 \\ 'é'".length());
    System.out.println(new char[] {'a', 'b'});
    IO.println(new StringBuilder("a🦆b🐢").reverse());
    for (Object array : new Object[] {new int[0], new long[0], new short[0], new byte[0], new char[0], new boolean[0], new float[0], new double[0]})
        IO.print(array.getClass().getSimpleName() + " " + array.getClass().getCanonicalName() + " " + array.getClass().getName() + " ");
    IO.println(new int[0][0].getClass().getSimpleName() + " " + new double[0][0].getClass().getSimpleName() + " " + new char[0][0].getClass().getSimpleName() + " " + new String[0][0].getClass().getSimpleName());
    IO.println(Runtime.version().feature() + " " + System.getProperty("java.version").split("\\.")[0]);
    IO.println(TimeZone.getDefault().getID() + " " + java.time.Instant.EPOCH.atZone(java.time.ZoneId.systemDefault()) + " " + new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm").format(new Date(0)));
}
