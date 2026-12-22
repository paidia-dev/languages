// Exceptions: their messages, what is thrown on the way, and the trace of one that nothing catches.
static void Try(Action action) { try { action(); } catch (Exception e) { Console.WriteLine($"{e.GetType()}: {e.Message}"); } }

int zero = 0; string? nothing = null; object text = "text"; int[] numbers = [1, 2];
Try(() => Console.WriteLine(1 / zero));
Try(() => Console.WriteLine(nothing!.Length));
Try(() => Console.WriteLine(numbers[2]));
Try(() => new List<int>()[0].ToString());
Try(() => numbers.First(n => n > 5));
Try(() => numbers.Single());
Try(() => new Dictionary<string, int>().Add(null!, 1));
Try(() => "abc".Substring(5));
Try(() => Enum.Parse<DayOfWeek>("Someday"));
Try(() => File.ReadAllText("/no/such/file"));
Try(() => throw new NotImplementedException());
Try(() => ArgumentOutOfRangeException.ThrowIfNegative(-1, "size"));
Try(() => { var list = new List<int> { 1 }; foreach (int n in list) list.Add(n); });
Try(() => ((object[])new string[1])[0] = 1);
Try(() => Convert.FromBase64String("!"));
Try(() => decimal.MaxValue.ToString(new string('q', 1)));
Try(() => { decimal d = decimal.MaxValue; d *= 2; });
Try(() => checked((byte)(numbers.Length + 300)).ToString());

try { try { throw new IOException("first"); } finally { Console.WriteLine("finally"); } }
catch (Exception e) when (e.Message == "other") { Console.WriteLine("not here"); }
catch (IOException e) { Console.WriteLine($"caught {e.Message}"); }

try { Outer.Start(); }
catch (Exception e) { Console.WriteLine(e); }
await Outer.Later(2);

class Outer
{
    public static void Start() { try { new Outer().Middle<int>([1]); } catch (Exception e) { throw new InvalidOperationException("wrapped", e); } }
    void Middle<T>(List<T> list) => list.ForEach(one => Inner(one));
    static void Inner(object? one) => throw new CustomException { Data = { ["one"] = one } };
    public static async Task Later(int depth)
    {
        await Task.Yield();
        if (depth == 0) throw new CustomException();
        await Later(depth - 1);
    }
}
class CustomException() : Exception("custom message");
