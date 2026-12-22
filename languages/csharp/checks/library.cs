// The class library: LINQ, collections, text, regular expressions, JSON, XML, dates, streams.
using System.Collections.Concurrent;
using System.Collections.Frozen;
using System.Collections.Immutable;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml.Linq;

string[] words = ["pear", "Apple", "fig", "banana", "cherry", "date", "élan", "zebra", "Zoo", "apple"];
Console.WriteLine(string.Join(" ", words.Order()));
Console.WriteLine(string.Join(" ", words.Order(StringComparer.Ordinal)));
Console.WriteLine(string.Join(" ", words.OrderBy(w => w.Length).ThenByDescending(w => w)));
foreach (var group in words.GroupBy(w => w.Length).OrderBy(g => g.Key)) Console.Write($"{group.Key}:{group.Count()} ");
Console.WriteLine();
Console.WriteLine(string.Join(" ", words.Chunk(4).Select(c => c.Length)) + " " + words.CountBy(w => char.ToLower(w[0])).MaxBy(p => p.Value) + " " + words.Index().Last());
Console.WriteLine(Enumerable.Range(1, 5).Aggregate((a, b) => a * b) + " " + Enumerable.Range(1, 4).Zip("abcd").Skip(1).First() + " " + string.Join(",", Enumerable.Range(0, 20).AsParallel().Where(n => n % 7 == 0).Order()));
var joined = from w in words join n in Enumerable.Range(3, 2) on w.Length equals n select w + n;
Console.WriteLine(string.Join(" ", joined));

var queue = new PriorityQueue<string, int>([("late", 9), ("soon", 1), ("next", 5)]);
while (queue.TryDequeue(out string? item, out int when)) Console.Write($"{item}@{when} ");
Console.WriteLine();
var immutable = ImmutableSortedDictionary<string, int>.Empty.Add("b", 2).Add("a", 1);
Console.WriteLine($"{immutable.First()} {immutable.SetItem("a", 5)["a"]} {new[] { 1, 2, 2 }.ToFrozenSet().Count}");
var concurrent = new ConcurrentDictionary<int, int>();
Parallel.For(0, 100, n => concurrent.AddOrUpdate(n % 3, 1, (_, old) => old + 1));
Console.WriteLine(string.Join(" ", concurrent.OrderBy(p => p.Key)));
Console.WriteLine(new SortedSet<int> { 5, 1, 3 }.GetViewBetween(2, 9).Count + " " + new LinkedList<int>([1, 2]).Last!.Value + " " + new BitArrayText([true, false]));

var text = new StringBuilder("one").Append(' ').AppendFormat("{0,6:F2}|{1,-5}|", 3.14159, "ab").AppendJoin('/', [1, 2]).Insert(0, "> ").Replace("one", "ONE");
Console.WriteLine(text);
Console.WriteLine("a,b;;c".Split([',', ';'], StringSplitOptions.RemoveEmptyEntries).Length + " " + "  x ".Trim() + " " + "abc".PadLeft(5, '*') + " " + "Straße".ToUpper() + " " + "I".ToLowerInvariant() + " " + "résumé".Normalize(NormalizationForm.FormD).Length);
Console.WriteLine("naïve café".IndexOf("cafe", StringComparison.InvariantCultureIgnoreCase) + " " + string.Compare("a", "B") + " " + string.CompareOrdinal("a", "B") + " " + "ß".Equals("SS", StringComparison.InvariantCultureIgnoreCase));
Console.WriteLine(new StringInfoLength("👩‍👩‍👧 e\u0301"));

var match = Regex.Match("2026-03-14 and 1999-12-31", @"(?<year>\d{4})-(?<month>\d\d)");
Console.WriteLine(match.Groups["year"].Value + " " + match.NextMatch().Groups["month"] + " " + Regex.Replace("John Smith", @"(\w+) (\w+)", "$2, $1") + " " + Regex.IsMatch("aaaa", "^(a+)+$", RegexOptions.Compiled) + " " + string.Join("|", Regex.Split("a1b22c", @"\d+")));
Console.WriteLine(string.Join(" ", Numbers.Found().Matches("x1 yy22 z333").Select(m => m.Value)));

var order = new Order("Ada", [new("tea", 2.50m), new("cake", 4m)], DateTimeOffset.UnixEpoch);
string json = JsonSerializer.Serialize(order, new JsonSerializerOptions { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
Console.WriteLine(json);
Console.WriteLine(JsonSerializer.Deserialize<Order>(json, JsonSerializerOptions.Web)!.Lines.Sum(l => l.Price));
Console.WriteLine(JsonNode.Parse("""{"a":[1,2,{"b":null}]}""")!["a"]![1]);
try { JsonSerializer.Deserialize<Order>("{\"Customer\": 5}"); } catch (JsonException e) { Console.WriteLine(e.Message); }

var xml = XElement.Parse("<list><item n='1'>a</item><item n='2'>b</item></list>");
Console.WriteLine(string.Join(" ", from i in xml.Elements("item") select (int)i.Attribute("n")! + i.Value));
xml.Add(new XElement("item", new XAttribute("n", 3), "c & d"));
Console.WriteLine(xml);

Console.WriteLine(Convert.ToHexString(SHA256.HashData("abc"u8)).ToLower() + " " + Convert.ToBase64String("hello"u8));
using var packed = new MemoryStream();
using (var zip = new GZipStream(packed, CompressionLevel.Optimal, leaveOpen: true)) zip.Write(Encoding.UTF8.GetBytes(new string('a', 10_000)));
packed.Position = 0;
using var reader = new StreamReader(new GZipStream(packed, CompressionMode.Decompress));
Console.WriteLine($"{packed.Length < 100} {reader.ReadToEnd().Length}");
File.WriteAllLines("notes.txt", ["first", "second"]);
Console.WriteLine($"{File.ReadLines("notes.txt").Last()} {new FileInfo("notes.txt").Length} {Path.GetFileNameWithoutExtension("/a/b.tar.gz")} {File.Exists("none")}");
File.Delete("notes.txt");
Console.WriteLine(Encoding.Unicode.GetByteCount("añ") + " " + Encoding.Latin1.GetString([0xe9]) + " " + Encoding.UTF8.GetString([0xff]));
var random = new Random(42);
Console.WriteLine($"{random.Next(100)} {random.Next(100)} {random.NextDouble():F6} {string.Join(",", random.GetItems([1, 2, 3], 4))}");
Console.WriteLine(new Guid("00112233-4455-6677-8899-aabbccddeeff").ToByteArray()[0] + " " + Version.Parse("1.2.3") + " " + new Uri("https://example.org:8080/a?b=c#d").Query);

record Line(string Name, decimal Price);
record Order(string Customer, List<Line> Lines, DateTimeOffset At);
class BitArrayText(bool[] bits) { public override string ToString() => string.Concat(new System.Collections.BitArray(bits).Cast<bool>().Select(b => b ? 1 : 0)); }
class StringInfoLength(string text) { public override string ToString() => $"{text.Length} {new System.Globalization.StringInfo(text).LengthInTextElements} {text.EnumerateRunes().Count()}"; }
static partial class Numbers { [GeneratedRegex(@"\d+")] public static partial Regex Found(); }
