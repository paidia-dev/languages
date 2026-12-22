// Standard input, and the program's arguments as `args`.
Console.Write("What is your name? ");
string? name = Console.ReadLine();
Console.WriteLine(string.IsNullOrEmpty(name) ? "Hello, whoever you are!" : $"Hello, {name}!");

int lines = 0;
while (Console.ReadLine() is not null) lines++;
Console.WriteLine($"{lines} more lines, {args.Length} arguments: [{string.Join(", ", args)}]");
