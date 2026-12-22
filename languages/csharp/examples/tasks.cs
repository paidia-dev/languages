// Tasks take turns on the page's one thread: a wait of one lets the others go on.

string[] meals = await Task.WhenAll(Cook("soup", 300), Cook("bread", 100), Cook("tea", 200));
Console.WriteLine($"Served: {string.Join(", ", meals)}");

await foreach (int left in CountDown(3))
    Console.Write($"{left}... ");
Console.WriteLine("done");

static async Task<string> Cook(string meal, int milliseconds)
{
    Console.WriteLine($"{meal} started");
    await Task.Delay(milliseconds);
    Console.WriteLine($"{meal} ready");
    return meal;
}

static async IAsyncEnumerable<int> CountDown(int from)
{
    for (int left = from; left > 0; left--)
    {
        await Task.Delay(50);
        yield return left;
    }
}
