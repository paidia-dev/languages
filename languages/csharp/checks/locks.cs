// Code that waits while it holds a lock keeps the others out, though all of them share one thread.
int shared = 0;
object gate = new();
Task late;
lock (gate)
{
    Console.WriteLine($"{Task.Run(() => Monitor.TryEnter(gate)).Result} {Task.Run(() => Monitor.TryEnter(gate, 10)).Result}");
    late = Task.Run(() => { lock (gate) shared = 5; });
    Task.Delay(50).Wait();
    Console.WriteLine(shared);
}
await late;
Console.WriteLine(shared);

// Three tasks read, wait and write.
async Task Withdraw(string name, Action enter, Action leave, Action wait)
{
    int balance = 100;
    await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => Task.Run(() =>
    {
        enter();
        try { int before = balance; wait(); balance = before - 10; }
        finally { leave(); }
    })));
    Console.WriteLine($"{name} {balance}");
}
void Sleep() => Thread.Sleep(5);
await Withdraw("Monitor", () => Monitor.Enter(gate), () => Monitor.Exit(gate), Sleep);
await Withdraw("Monitor and a delay", () => Monitor.Enter(gate), () => Monitor.Exit(gate), () => Task.Delay(5).Wait());
var light = new Lock();
await Withdraw("Lock", light.Enter, light.Exit, Sleep);
var mutex = new Mutex();
await Withdraw("Mutex", () => mutex.WaitOne(), mutex.ReleaseMutex, Sleep);
var semaphore = new Semaphore(1, 1);
await Withdraw("Semaphore", () => semaphore.WaitOne(), () => semaphore.Release(), Sleep);
var slim = new SemaphoreSlim(1);
await Withdraw("SemaphoreSlim", slim.Wait, () => slim.Release(), Sleep);
var book = new ReaderWriterLockSlim();
await Withdraw("ReaderWriterLockSlim", book.EnterWriteLock, book.ExitWriteLock, Sleep);

// A semaphore that tells: who waited for it can wait for others then.
var ready = new SemaphoreSlim(0);
bool done = false;
var teller = Task.Run(async () => { ready.Release(); await Task.Delay(5); done = true; });
ready.Wait();
while (!done) Thread.Sleep(1);
Console.WriteLine(done);

// Waits that others end: a pulse for all, a token, and a time limit that a loop asks for.
bool go = false;
int woken = 0;
var waiting = Enumerable.Range(0, 3).Select(_ => Task.Run(() => { lock (gate) { while (!go) Monitor.Wait(gate); woken++; } })).ToArray();
await Task.Delay(20);
lock (gate) { go = true; Monitor.PulseAll(gate); }
await Task.WhenAll(waiting);
Console.WriteLine(woken);
using var cancel = new CancellationTokenSource(20);
try { new TaskCompletionSource().Task.Wait(cancel.Token); } catch (OperationCanceledException e) { Console.WriteLine(e.Message); }
using var limit = new CancellationTokenSource(20);
long rounds = 0;
while (!limit.IsCancellationRequested) rounds++;
Console.WriteLine(rounds > 0);
