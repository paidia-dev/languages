// Tasks, async streams, channels, timers, cancellation and locks: what a program sees of them on one
// thread is an order that .NET allows on many.
using System.Diagnostics;
using System.Threading.Channels;

static async Task<int> After(int milliseconds, int value) { await Task.Delay(milliseconds); return value; }

Console.WriteLine(string.Join(" ", await Task.WhenAll(After(60, 1), After(20, 2), After(40, 3))));
Console.WriteLine(await await Task.WhenAny(After(400, 1), After(20, 2)));
Console.WriteLine(Task.Run(() => After(10, 5)).Result + After(10, 6).GetAwaiter().GetResult());
await foreach (var done in Task.WhenEach(After(120, 1), After(20, 2))) Console.Write($"{await done} ");
Console.WriteLine();

var channel = Channel.CreateBounded<int>(2);
var producer = Task.Run(async () => { for (int i = 1; i <= 5; i++) await channel.Writer.WriteAsync(i); channel.Writer.Complete(); });
int total = 0;
await foreach (int n in channel.Reader.ReadAllAsync()) total += n;
await producer;
Console.WriteLine(total);

using var cancel = new CancellationTokenSource(30);
try { await Task.Delay(Timeout.Infinite, cancel.Token); } catch (OperationCanceledException e) { Console.WriteLine($"{e.GetType().Name}: {e.Message}"); }
try { await Task.Run(() => throw new InvalidOperationException("in a task")); } catch (InvalidOperationException e) { Console.WriteLine(e.Message); }
try { Task.Run(() => throw new InvalidOperationException("waited for")).Wait(); } catch (AggregateException e) { Console.WriteLine(e.Message); }
var both = Task.WhenAll(Task.FromException(new Exception("one")), Task.FromException(new Exception("two")));
try { await both; } catch (Exception e) { Console.WriteLine($"{e.Message} of {both.Exception!.InnerExceptions.Count}"); }
Console.WriteLine($"{Task.CompletedTask.Status} {both.Status} {Task.FromCanceled(cancel.Token).Status}");

int ticks = 0;
var ticked = new TaskCompletionSource();
using (new Timer(_ => { if (++ticks == 3) ticked.TrySetResult(); }, null, 10, 10)) await ticked.Task;
Console.WriteLine(ticks >= 3);
using var periodic = new PeriodicTimer(TimeSpan.FromMilliseconds(10));
for (int i = 0; i < 2; i++) await periodic.WaitForNextTickAsync();

int count = 0;
object gate = new();
var free = new SemaphoreSlim(1);
await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => Task.Run(async () => { lock (gate) count++; await free.WaitAsync(); try { await Task.Yield(); count++; } finally { free.Release(); } })));
Console.WriteLine(count);
Parallel.Invoke(() => Interlocked.Increment(ref count), () => Interlocked.Increment(ref count));
Console.WriteLine(Parallel.ForEach(Enumerable.Range(0, 10), n => Interlocked.Add(ref count, n)).IsCompleted + " " + count);
var signal = new ManualResetEventSlim();
ThreadPool.QueueUserWorkItem(_ => signal.Set());
Console.WriteLine(signal.Wait(5000));
var clock = Stopwatch.StartNew();
Thread.Sleep(50);
Console.WriteLine(clock.ElapsedMilliseconds >= 49);
var local = new AsyncLocal<int> { Value = 1 };
await Task.Run(() => local.Value = 2);
Console.WriteLine(local.Value);
Console.WriteLine(await Lazily().Take(3).Select(n => n * n).ToArrayAsync() is [0, 1, 4]);
static async IAsyncEnumerable<int> Lazily() { for (int i = 0; ; i++) { await Task.Yield(); yield return i; } }
