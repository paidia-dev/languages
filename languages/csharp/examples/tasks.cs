// Four computers make their backups, two at a time: a third one waits for a free place.
var places = new SemaphoreSlim(2);

Task<string>[] backups =
[
    Save("attic", 300), Save("kitchen", 100), Save("office", 260), Save("garage", 120),
];

// Each one is told as soon as it is done, whichever that is.
await foreach (var backup in Task.WhenEach(backups))
    Console.WriteLine($"{await backup} is safe.");

Console.WriteLine($"All {backups.Length} are.");

async Task<string> Save(string computer, int milliseconds)
{
    await places.WaitAsync();
    try
    {
        Console.WriteLine($"{computer} …");
        await Task.Delay(milliseconds);
        return computer;
    }
    finally
    {
        places.Release();
    }
}
