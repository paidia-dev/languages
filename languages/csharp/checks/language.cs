// The language: records, patterns, generics, spans, closures, iterators, operators, extensions.
using System.Collections;
using System.Diagnostics.CodeAnalysis;
using System.Numerics;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

// Records, with their equality, printing and copies.
var here = new Place("here", new Point(1, 2)) { Tags = ["a", "b"] };
Console.WriteLine(here);
Console.WriteLine(here == here with { } ? "equal" : "different");
Console.WriteLine(here with { Name = "there", At = here.At with { Y = -7 } });
Console.WriteLine(new Point(3, 4).GetHashCode() == new Point(3, 4).GetHashCode());
var (name, (x, y)) = here;
Console.WriteLine($"{name} {x} {y}");

// Patterns.
object?[] values = [null, 0, -5, 42, 3.5, "text", "", 'c', new[] { 1, 2, 3 }, new List<int> { 1 }, new Point(0, 9), (1, "two"), DayOfWeek.Friday, 10m];
foreach (object? value in values) Console.WriteLine(Name(value));
static string Name(object? value) => value switch
{
    null => "null",
    int and < 0 => "negative",
    0 => "zero",
    int n when n % 2 == 0 => $"even {n}",
    double d => $"double {d}",
    string { Length: 0 } => "empty text",
    string s => $"text of {s.Length}",
    char c and >= 'a' and <= 'z' => $"letter {c}",
    int[] and [var first, .., var last] => $"from {first} to {last}",
    IList { Count: 1 } => "one element",
    Point { X: 0, Y: var up } => $"on the axis at {up}",
    (int one, string two) => $"pair {one} {two}",
    DayOfWeek.Saturday or DayOfWeek.Sunday => "weekend",
    DayOfWeek day => $"{day:D} {day:G}",
    _ => value.GetType().ToString(),
};

// Generics: constraints, variance, static members of interfaces, default values.
Console.WriteLine($"{Sum([1, 2, 3])} {Sum([1.5, 2.5])} {Sum([1.1m, 2.2m])} {Sum<BigInteger>([BigInteger.One << 70, 1])}");
static T Sum<T>(params ReadOnlySpan<T> all) where T : INumber<T> { T sum = T.Zero; foreach (T one in all) sum += one; return sum; }
IEnumerable<object> objects = new List<string> { "co", "variant" };
Console.WriteLine(string.Join("", objects));
Console.WriteLine(typeof(Dictionary<string, List<int?>>));
Console.WriteLine(new Stack<Stack<int>>().GetType().Name);
Console.WriteLine(default((int, string?, bool)));

// Spans, stack memory, references, unsafe code.
Span<byte> bytes = stackalloc byte[8];
MemoryMarshal.Write(bytes, 0x0102030405060708);
Console.WriteLine(Convert.ToHexString(bytes));
Console.WriteLine(Convert.ToHexString(bytes[^3..]));
int[] numbers = [5, 3, 9];
ref int largest = ref Largest(numbers);
largest = 0;
Console.WriteLine(string.Join(",", numbers));
static ref int Largest(int[] from) { int at = 0; for (int i = 1; i < from.Length; i++) if (from[i] > from[at]) at = i; return ref from[at]; }
unsafe { fixed (int* p = numbers) Console.WriteLine($"{*(p + 1)} {sizeof(Point)}"); }

// Closures, iterators, local functions, delegates, events.
var actions = new List<Func<int>>();
for (int i = 0; i < 3; i++) { int copy = i; actions.Add(() => copy * 10 + i); }
Console.WriteLine(string.Join(" ", actions.Select(a => a())));
Console.WriteLine(string.Join(" ", Primes().Take(10)));
static IEnumerable<int> Primes()
{
    var found = new List<int>();
    try { for (int n = 2; ; n++) if (found.TrueForAll(p => n % p != 0)) { found.Add(n); yield return n; } }
    finally { Console.WriteLine($"stopped after {found[^1]}"); }
}
var bell = new Bell();
bell.Rung += times => Console.WriteLine($"rung {times}");
bell.Rung += times => Console.WriteLine($"again {times}");
bell.Ring(); bell.Ring();

// Operators, conversions, indexers, overflow.
Money price = 3.5m;
Console.WriteLine($"{price + 1.25m} {(decimal)price} {price > 3m} {-price}");
Console.WriteLine(unchecked((byte)300) + " " + unchecked(int.MaxValue + 1 * numbers.Length));
try { checked { int big = int.MaxValue - 2 + numbers.Length; Console.WriteLine(big); } } catch (OverflowException e) { Console.WriteLine(e.Message); }
double[] odd = [3.99, -3.99, 1e18, double.NaN, 1e20, -1.0];
Console.WriteLine(string.Join(" ", odd.Select(d => $"{(int)d} {(long)d} {(uint)d} {(byte)d}")));
Console.WriteLine($"{7 / 2} {-7 / 2} {-7 % 3} {7.0 / 0} {-1.0 / 0} {0.0 / 0} {1 >>> 33} {-8 >> 1} {-8 >>> 28}");
var grid = new Grid(); grid[1, 2] = 'x'; grid[^1] = 'z'; Console.WriteLine($"{grid[1, 2]}{grid[^1]}{grid[0, 0]}");

// Extension members, primary constructors, collection expressions, raw and UTF-8 text, nameof, caller.
Console.WriteLine("word".Doubled + " " + "abc".Reverse() + " " + string.Hello);
Console.WriteLine($$"""{ "a": {{numbers.Length}} }""");
Console.WriteLine("é€"u8.Length + " " + nameof(Bell.Rung) + " " + nameof(List<>));
Where();
static void Where([CallerLineNumber] int line = 0, [CallerMemberName] string member = "", [CallerArgumentExpression(nameof(line))] string? said = null) => Console.WriteLine($"{line > 0} {member} {said ?? "nothing"}");
List<int> spread = [.. numbers, .. Enumerable.Range(7, 2)];
Console.WriteLine(string.Join(",", spread));
Console.WriteLine(TryHalf(7, out int half) ? half : -1);
static bool TryHalf(int of, [NotNullWhen(true)] out int half) { half = of / 2; return of % 2 == 0; }
using (new Closing("outer")) { using var inner = new Closing("inner"); Console.WriteLine("inside"); }
goto end;
end: Console.WriteLine(string.Join("|", args));

record Place(string Name, Point At) { public string[] Tags { get; init; } = []; public override string ToString() => $"{Name}@{At}[{string.Join(",", Tags)}]"; }
readonly record struct Point(int X, int Y);
class Bell { int times; public event Action<int>? Rung; public void Ring() => Rung?.Invoke(++times); }
readonly struct Money(decimal amount) : IComparable<Money>
{
    readonly decimal amount = amount;
    public static implicit operator Money(decimal amount) => new(amount);
    public static explicit operator decimal(Money money) => money.amount;
    public static Money operator +(Money one, Money other) => new(one.amount + other.amount);
    public static Money operator -(Money one) => new(-one.amount);
    public static bool operator >(Money one, Money other) => one.CompareTo(other) > 0;
    public static bool operator <(Money one, Money other) => one.CompareTo(other) < 0;
    public int CompareTo(Money other) => amount.CompareTo(other.amount);
    public override string ToString() => $"{amount:C}";
}
class Grid
{
    readonly char[] cells = Enumerable.Repeat('.', 9).ToArray();
    public char this[int row, int column] { get => cells[row * 3 + column]; set => cells[row * 3 + column] = value; }
    public char this[Index index] { get => cells[index]; set => cells[index] = value; }
}
class Closing(string name) : IDisposable { public void Dispose() => Console.WriteLine($"closed {name}"); }
static class Extensions
{
    extension(string text) { public string Doubled => text + text; public string Reverse() => new(text.ToCharArray().Reverse().ToArray()); public static string Hello => "hello"; }
}
