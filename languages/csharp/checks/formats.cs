// Numbers, dates and cultures as text, and back.
using System.Globalization;
using System.Numerics;

Console.WriteLine(CultureInfo.CurrentCulture.Name + " " + CultureInfo.CurrentUICulture.Name);
Console.WriteLine($"{1234.5678:C} {1234.5678:N1} {0.1234:P1} {1234.5678:E2} {1234.5678:F0} {1234567:N0} {255:X} {255:x8} {5:D3} {5:B8} {1e21} {1e-7} {123456789.123456789} {float.MaxValue} {double.Epsilon} {-0.0}");
Console.WriteLine($"{1.0} {100.0f} {0.1f + 0.2f} {0.1 + 0.2} {1.0 / 3} {1m / 3} {1.10m} {1.10m * 2} {decimal.MaxValue} {79228162514264337593543950335m / 3m}");
Console.WriteLine($"{2.5:F0} {3.5:F0} {Math.Round(2.5)} {Math.Round(3.5)} {Math.Round(2.5, MidpointRounding.AwayFromZero)} {Math.Round(2.675, 2)} {Math.Round(2.675m, 2)} {decimal.Round(1.005m, 2)}");
Console.WriteLine($"{1234.5:#,##0.00;(#,##0.00);zero} {-1234.5:#,##0.00;(#,##0.00);zero} {0:#,##0.00;(#,##0.00);zero} {0.5:00.0%} {42:0000} {1234567890:###-###-####}");
Console.WriteLine($"{Math.Sin(1)} {Math.Exp(1)} {Math.Pow(2, 0.5)} {Math.Log(10)} {Math.Atan2(1, 2)} {Math.Tan(1.5)} {Math.FusedMultiplyAdd(0.1, 10, -1)} {MathF.Sqrt(2)}");
Console.WriteLine($"{(Half)0.1} {Int128.MaxValue} {UInt128.MaxValue:N0} {BigInteger.Parse("123456789012345678901234567890") * 3} {new Complex(1, 2) * new Complex(3, -1)}");
var date = new DateTime(2026, 2, 3, 14, 5, 9, 78, DateTimeKind.Utc);
foreach (string format in (string[])["d", "D", "f", "F", "g", "G", "m", "o", "r", "s", "t", "T", "u", "U", "y", "yyyy-MM-dd HH:mm:ss.fff", "ddd dd MMM yy h:mm tt"]) Console.WriteLine($"{format}: {date.ToString(format)}");
Console.WriteLine($"{date} {date.AddMonths(1).DayOfWeek} {date - date.AddDays(-1.5)} {TimeSpan.FromSeconds(3661.5):c} {TimeSpan.FromHours(30):g} {new TimeOnly(9, 5)} {new DateOnly(2024, 2, 29).AddYears(1)}");
Console.WriteLine($"{new DateTimeOffset(2026, 2, 3, 4, 5, 6, TimeSpan.FromHours(5.5))} {DateTime.Parse("2026-02-03T04:05:06Z").ToUniversalTime():o} {DateTime.IsLeapYear(1900)} {ISOWeek.GetWeekOfYear(date)}");
foreach (string id in (string[])["Europe/Berlin", "America/New_York", "Asia/Kolkata", "Australia/Lord_Howe"])
{
    var zone = TimeZoneInfo.FindSystemTimeZoneById(id);
    Console.WriteLine($"{id} {TimeZoneInfo.ConvertTimeFromUtc(date, zone):g} {zone.GetUtcOffset(date.AddMonths(6))} {zone.IsDaylightSavingTime(date.AddMonths(6))}");
}
foreach (string name in (string[])["", "en-GB", "de-DE", "fr-FR", "es-ES", "pt-BR", "ru-RU", "tr-TR", "hi-IN", "ja-JP", "sv-SE", "he-IL"])
{
    var culture = CultureInfo.GetCultureInfo(name);
    Console.WriteLine($"{name}: {culture.EnglishName} | {culture.NativeName} | {(-1234567.891).ToString("N2", culture)} | {1234.5.ToString("C", culture)} | {0.256.ToString("P", culture)} | {date.ToString("D", culture)} | {date.ToString("g", culture)} | {culture.DateTimeFormat.FirstDayOfWeek}");
}
var turkish = CultureInfo.GetCultureInfo("tr-TR");
Console.WriteLine("title i".ToUpper(turkish) + " " + "I".ToLower(turkish) + " " + turkish.TextInfo.ToTitleCase("istanbul izmir"));
Console.WriteLine(string.Join(" ", ((string[])["z", "ä", "a", "o", "ö"]).Order(StringComparer.Create(CultureInfo.GetCultureInfo("sv-SE"), false))) + " " + string.Join(" ", ((string[])["z", "ä", "a", "o", "ö"]).Order(StringComparer.Create(CultureInfo.GetCultureInfo("de-DE"), false))));
Console.WriteLine(double.Parse("1.234,5", CultureInfo.GetCultureInfo("de-DE")) + " " + int.Parse("(1,234)", NumberStyles.AllowParentheses | NumberStyles.AllowThousands) + " " + int.TryParse("12a", out _) + " " + Convert.ToInt32("ff", 16) + " " + double.Parse("1e400") + " " + bool.Parse("TRUE"));
CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
Console.WriteLine($"{1234.5:N2} {date:D} {1.5} {FormattableString.Invariant($"{1.5}")} {1.5.ToString(CultureInfo.InvariantCulture)}");
foreach (string bad in (string[])["abc", "99999999999", ""]) try { int.Parse(bad); } catch (Exception e) { Console.WriteLine($"{e.GetType().Name}: {e.Message}"); }
