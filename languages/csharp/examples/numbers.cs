// One method for every kind of number, and exact decimals beside binary fractions.
using System.Globalization;
using System.Numerics;

Console.WriteLine(Average([1, 2, 4]));
Console.WriteLine(Average([1.0, 2.0, 4.0]));
Console.WriteLine(Average([1m, 2m, 4m]));

Console.WriteLine($"{0.1 + 0.2} as double, {0.1m + 0.2m} as decimal");
Console.WriteLine($"2^100 = {BigInteger.Pow(2, 100):N0}");

// Culture decides how a number or a date is written.
foreach (string name in (string[])["en-US", "de-DE", "fr-FR", "ja-JP"])
{
    var culture = CultureInfo.GetCultureInfo(name);
    Console.WriteLine($"{name}: {1234567.891.ToString("N2", culture)}, {new DateOnly(2026, 3, 14).ToString("D", culture)}");
}

// Spans: slices of the same memory, without a copy.
Span<int> squares = stackalloc int[8];
for (int i = 0; i < squares.Length; i++) squares[i] = i * i;
squares[2..5].Reverse();
Console.WriteLine(string.Join(" ", squares.ToArray()));

static T Average<T>(ReadOnlySpan<T> numbers) where T : INumber<T>
{
    T sum = T.Zero;
    foreach (T number in numbers) sum += number;
    return sum / T.CreateChecked(numbers.Length);
}
