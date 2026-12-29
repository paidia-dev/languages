// How long did you work? Each line of the input is a start and an end, such as 8:15 12:00.
// The argument is how many hours a day should have.
var goal = TimeSpan.FromHours(args.Length > 0 ? double.Parse(args[0]) : 8);
var sum = TimeSpan.Zero;

while (Console.ReadLine() is { } line)
{
    if (line.Split(' ') is not [var start, var end]
        || !TimeOnly.TryParse(start, out var from) || !TimeOnly.TryParse(end, out var till))
    {
        Console.WriteLine($"Not two times: {line}");
        continue;
    }

    // A shift may end after midnight: the difference of two `TimeOnly` knows that.
    sum += till - from;
    Console.WriteLine($"{from:HH:mm} to {till:HH:mm}  {till - from:h\\:mm}  in all {sum:h\\:mm}");
}

var rest = goal - sum;
Console.WriteLine(rest > TimeSpan.Zero ? $"Still {rest:h\\:mm} to go" : $"Done, and {rest:h\\:mm} more");
