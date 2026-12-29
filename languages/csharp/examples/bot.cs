// A chat bot reads its commands with patterns: a list, its first words, and the rest.
string[] chat =
[
    "/remind 20 take the bread out",
    "/remind tomorrow call Mum",
    "/roll 3",
    "/split 86.40 4",
    "/split 86.40",
    "good night",
];

foreach (string line in chat)
{
    Console.WriteLine($"> {line}");
    Console.WriteLine($"  {Answer(line.Split(' '))}");
}

static string Answer(string[] words) => words switch
{
    ["/remind", var time, .. var what] when int.TryParse(time, out int minutes)
        => $"In {minutes} minutes: {string.Join(' ', what)}",
    ["/remind", ..] => "In how many minutes?",
    ["/roll", "1" or "2" or "3" or "4" or "5"] => "The dice say " + Roll(int.Parse(words[1])),
    ["/split", var bill, var people] => $"Everybody pays {decimal.Parse(bill) / int.Parse(people):F2}",
    [['/', .. var command], ..] => $"I do not know {command} like that.",
    _ => "(a bot listens to commands only)",
};

// The seed makes each run the same. Leave it out for luck.
static string Roll(int dice)
{
    var random = new Random(7);
    return string.Join(' ', Enumerable.Range(0, dice).Select(_ => "⚀⚁⚂⚃⚄⚅"[random.Next(6)]));
}
