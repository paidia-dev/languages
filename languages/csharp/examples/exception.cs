// An exception that nothing catches ends the program, with its trace.
var orders = new Dictionary<string, int> { ["tea"] = 2, ["cake"] = 1 };

Console.WriteLine($"tea: {Price("tea")}");
Console.WriteLine($"pie: {Price("pie")}");

int Price(string item) => orders[item] * 3;
