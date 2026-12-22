using System.Reflection;
using System.Runtime.CompilerServices;

namespace Playground;

/// <summary>
/// Waiting on the page's one thread. .NET's browser library refuses to wait (<c>task.Result</c>,
/// <c>Monitor.Wait</c>) or stops for ever (<c>WaitHandle.WaitOne</c>, F#'s
/// <c>Async.RunSynchronously</c>), since nothing else can run meanwhile. Here the waiting thread does
/// the work it waits for: it takes the thread pool's items and the timers that are due, one by one,
/// until its condition holds or its time is up. If nothing is left that could end the wait, it says so.
///
/// The library's methods reach this class through the build (../patch): a new release whose methods
/// differ fails there.
/// </summary>
[System.Diagnostics.StackTraceHidden]
public static class Waits
{
    const string Core = "System.Private.CoreLib";
    const string Alone =
        "This wait would never end. A page gives a program one thread: while one part waits, only tasks and timers that have not begun can run, and none that could end the wait is left.";
    const string Locked =
        "This wait for a lock would never end. A page gives a program one thread: the code that holds the lock waits itself, and goes on only when this task has ended.";

    static readonly Type pool = CoreType("System.Threading.ThreadPool");
    static readonly Type queueType = CoreType("System.Threading.ThreadPoolWorkQueue");
    static readonly Type timers = CoreType("System.Threading.TimerQueue");

    // The pool's queues in the order in which it empties them. A thread of the pool has one of its own
    // too, which gives the newest first; the program's thread is none, so its tasks begin in order.
    static readonly object queue = Field(pool, null, "s_workQueue");
    static readonly Queue<object> urgent = (Queue<object>)Field(queueType, queue, "highPriorityWorkItems");
    static readonly Queue<object> others = (Queue<object>)Field(queueType, queue, "workItems");
    static readonly Action<object, Thread> dispatch = Static<Action<object, Thread>>(queueType, "DispatchWorkItem");
    static readonly Action<Thread> reset = Static<Action<Thread>>(typeof(ExecutionContext), "ResetThreadPoolThread");
    static readonly Func<long, long> fireTimers = Static<Func<long, long>>(timers, "PumpTimerQueue");
    static readonly Func<long> nextTimer = Static<Func<long>>(timers, "ShortestDueTime");
    static readonly FieldInfo timersToFire = timers.GetField("s_scheduledTimersToFire", BindingFlags.Static | BindingFlags.NonPublic)!;
    static readonly Func<IntPtr, int, bool, int> waitOne = Static<Func<IntPtr, int, bool, int>>(CoreType("System.Threading.WaitSubsystem"), "Wait");
    static readonly WaitHandles waitMany = Static<WaitHandles>(CoreType("System.Threading.WaitSubsystem"), "Wait");

    delegate int WaitHandles(ReadOnlySpan<IntPtr> handles, bool all, int milliseconds);

    static readonly ExecutionContext clean = ExecutionContext.Capture()!;

    /// <summary>How many work items and timers are on the stack, each waiting for the next.</summary>
    static int depth;
    static bool firing;

    /// <summary>When the first of the waits on the stack is over that have a time limit.</summary>
    static long soonest = long.MaxValue;
    static bool noted;
    /// <summary>What an async Main returned.</summary>
    static Task? main;

    static Type CoreType(string name) => typeof(object).Assembly.GetType(name, throwOnError: true)!;

    static T Static<T>(Type type, string name) where T : Delegate
    {
        var parameters = typeof(T).GetMethod("Invoke")!.GetParameters().Select(p => p.ParameterType).ToArray();
        return type.GetMethod(name, BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic, parameters)!.CreateDelegate<T>();
    }

    const BindingFlags Any = BindingFlags.Static | BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;

    static object Field(Type type, object? of, string name) => type.GetField(name, Any)!.GetValue(of)!;

    /// <summary>How many tasks of the program wait for their first turn.</summary>
    internal static int NotStarted(Assembly program) => others.Concat(urgent).Count(item =>
    {
        for (var type = item.GetType(); type != null; type = type.BaseType)
            foreach (var field in type.GetFields(Any | BindingFlags.DeclaredOnly))
                if (!field.IsStatic && field.GetValue(item) is Delegate work && work.Method.Module.Assembly == program) return true;
        return false;
    });

    /// <summary>Runs one timer or work item, if there is one.</summary>
    static bool RunOne()
    {
        long now = Environment.TickCount64;
        object? item = null;
        if (nextTimer() > now)
        {
            if (!urgent.TryDequeue(out item) && !others.TryDequeue(out item)) return false;
        }
        depth++;
        // As the pool does, in a context of its own: what the waiting code has set stays its own.
        ExecutionContext.Run(clean, Work, item);
        depth--;
        if (stuck != null && Unhandled.Report(stuck)) Unhandled.End(stuck);
        return true;
    }

    /// <summary>What a task found that waits for ever. The task keeps it, and often nobody asks.</summary>
    static Exception? stuck;

    static Exception Stuck(string why)
    {
        var found = new PlatformNotSupportedException(why);
        if (depth > 0) stuck = found;
        return found;
    }

    static void Work(object? item)
    {
        try
        {
            if (item == null) FireTimers();
            else dispatch(item, Thread.CurrentThread);
        }
        catch (StackOverflowException e) { Unhandled.End(e); } // A filter finds no stack to run on.
        catch (Exception e) when (Unhandled.Report(e)) { Unhandled.End(e); }
        reset(Thread.CurrentThread);
    }

    static void FireTimers()
    {
        // A timer's callback that waits comes here again while the library goes through its list.
        object? list = timersToFire.GetValue(null);
        bool outer = firing;
        if (outer) timersToFire.SetValue(null, Activator.CreateInstance(timersToFire.FieldType));
        firing = true;
        try { fireTimers(Environment.TickCount64); }
        finally
        {
            firing = outer;
            if (outer) timersToFire.SetValue(null, list);
        }
    }

    static bool Over(long start, int milliseconds) =>
        milliseconds >= 0 && Environment.TickCount64 - start >= milliseconds;

    /// <summary>One step of a wait that began at <paramref name="start"/>; false when its time is up.</summary>
    static bool Step(long start, int milliseconds)
    {
        if (Over(start, milliseconds)) return false;
        // An async Main that ends while something else waits ends the program there and then.
        if (depth > 0 && main is { IsCompleted: true }) Host.Finish(main);
        long outer = soonest;
        if (milliseconds >= 0) soonest = Math.Min(soonest, start + milliseconds);
        try { if (RunOne()) return true; }
        finally { soonest = outer; }
        long next = nextTimer();
        if (next == long.MaxValue && milliseconds < 0) throw Stuck(Alone);
        Pass(milliseconds < 0 ? next : Math.Min(next, start + milliseconds));
        return true;
    }

    /// <summary>Lets time pass. A worker has no way to sleep, so this counts.</summary>
    static void Pass(long until)
    {
        Host.Flush();
        while (Environment.TickCount64 < until) Thread.SpinWait(100);
    }

    // --- Locks ----------------------------------------------------------------------------------

    /// <summary>What is held: locks, mutexes, and semaphores that have no place left, each with the
    /// depth of what took it. On the only thread .NET would give each lock to whoever asks.</summary>
    static readonly List<(object What, int Depth)> held = [];
    /// <summary>How often something slept since the last of them was taken.</summary>
    static int slept;
    /// <summary>After so many sleeps others have their turn all the same: the code may wait for them.</summary>
    const int Patience = 100;

    /// <summary>Whether others can have their turn while something sleeps: not while it holds a lock,
    /// for which they could ask.</summary>
    static bool Free() => depth < Deepest && (held.Count == 0 || ++slept > Patience);

    /// <summary>Before a lock is taken; false if it cannot be had in the time given. What holds it is
    /// further down the stack and cannot go on before the code that asks has ended.</summary>
    [Through(Core, "System.Threading.Monitor", "Enter")]
    [Told(Core, "System.Threading.Monitor", "ReliableEnterTimeout")]
    [Told(Core, "System.Threading.Lock", "TryEnter_Inlined")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "TryEnterReadLock")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "TryEnterWriteLock")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "TryEnterUpgradeableReadLock")]
    public static bool Enter(object what, int milliseconds)
    {
        if (what == null) return true; // .NET refuses it.
        foreach (var one in held)
        {
            if (one.Depth >= depth) break;
            if (!ReferenceEquals(one.What, what)) continue;
            if (milliseconds < 0) throw Stuck(Locked);
            Pass(Environment.TickCount64 + milliseconds);
            return false;
        }
        Hold(what);
        return true;
    }

    /// <summary>From here on .NET tells of its locks.</summary>
    internal static void Begin()
    {
        var told = CoreType("System.Threading.Monitor");
        told.GetField(nameof(Enter))!.SetValue(null, (Func<object, int, bool>)Enter);
        told.GetField(nameof(Exit))!.SetValue(null, (Action<object>)Exit);
    }

    static void Hold(object what)
    {
        held.Add((what, depth));
        slept = 0;
    }

    [Told(Core, "System.Threading.Monitor", "Exit")]
    [Told(Core, "System.Threading.Lock", "ExitImpl")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "ExitReadLock")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "ExitWriteLock")]
    [Told(Core, "System.Threading.ReaderWriterLockSlim", "ExitUpgradeableReadLock")]
    [Before(Core, "System.Threading.Mutex", "ReleaseMutex")]
    public static void Exit(object what)
    {
        for (int at = held.Count - 1; at >= 0; at--)
            if (ReferenceEquals(held[at].What, what))
            {
                held.RemoveAt(at);
                break;
            }
    }

    [Before(Core, "System.Threading.Semaphore", "ReleaseCore")]
    [Before(Core, "System.Threading.SemaphoreSlim", "Release")]
    public static void Release(object semaphore, int count) => Exit(semaphore);

    // --- The waits of the library ---------------------------------------------------------------

    [Before(Core, "System.Threading.Tasks.Task", "SpinThenBlockingWait", "millisecondsTimeout")]
    public static int ForTask(Task task, int milliseconds, CancellationToken cancelled)
    {
        long start = Environment.TickCount64;
        // In a lock, `Task.Delay(…).Wait()` is a sleep.
        if (task.GetType().Name == "DelayPromise" && !cancelled.CanBeCanceled && !Free() && Timer(task) is { } timer)
        {
            long end = (long)Field(timer.GetType(), timer, "_startTicks") + (uint)Field(timer.GetType(), timer, "_dueTime");
            Pass(milliseconds < 0 ? end : Math.Min(end, start + milliseconds));
            if (Environment.TickCount64 >= end) task.GetType().GetMethod("CompleteTimedOut", Any)!.Invoke(task, null);
        }
        while (!task.IsCompleted)
        {
            cancelled.ThrowIfCancellationRequested();
            if (!Step(start, milliseconds)) break;
        }
        return 0;
    }

    static object? Timer(Task delay) => delay.GetType().GetField("_timer", Any)?.GetValue(delay);

    [Before(Core, "System.Threading.Tasks.Task", "WaitAllCore", "millisecondsTimeout")]
    public static int ForAll(ReadOnlySpan<Task> tasks, int milliseconds, CancellationToken cancelled)
    {
        if (milliseconds < -1) return milliseconds;
        long start = Environment.TickCount64;
        foreach (var task in tasks)
            while (task is { IsCompleted: false })
            {
                cancelled.ThrowIfCancellationRequested();
                if (!Step(start, milliseconds)) return 0;
            }
        return 0;
    }

    [Before(Core, "System.Threading.Tasks.Task", "WaitAnyCore", "millisecondsTimeout")]
    public static int ForAny(Task[] tasks, int milliseconds, CancellationToken cancelled)
    {
        if (milliseconds < -1 || tasks is not { Length: > 0 }) return milliseconds;
        long start = Environment.TickCount64;
        while (true)
        {
            foreach (var task in tasks)
                if (task is not { IsCompleted: false }) return 0;
            cancelled.ThrowIfCancellationRequested();
            if (!Step(start, milliseconds)) return 0;
        }
    }

    [Before(Core, "System.Threading.ManualResetEventSlim", "Wait", "millisecondsTimeout")]
    public static int ForEvent(ManualResetEventSlim set, int milliseconds, CancellationToken cancelled)
    {
        if (milliseconds < -1) return milliseconds;
        long start = Environment.TickCount64;
        while (!set.IsSet)
        {
            cancelled.ThrowIfCancellationRequested();
            if (!Step(start, milliseconds)) break;
        }
        return 0;
    }

    /// <summary>A barrier waits in short pieces, none of which would be found to have no end.</summary>
    [Before("System.Threading", "System.Threading.Barrier", "DiscontinuousWait")]
    public static void ForBarrier(object barrier, ManualResetEventSlim phase, int milliseconds, CancellationToken cancelled) =>
        ForEvent(phase, milliseconds, cancelled);

    [Before(Core, "System.Threading.SemaphoreSlim", "WaitCore", "millisecondsTimeout")]
    public static long ForSemaphore(SemaphoreSlim semaphore, long milliseconds, CancellationToken cancelled)
    {
        long start = Environment.TickCount64;
        int limit = (int)Math.Min(milliseconds, int.MaxValue);
        while (semaphore.CurrentCount == 0)
        {
            cancelled.ThrowIfCancellationRequested();
            if (!Step(start, limit)) break;
        }
        if (semaphore.CurrentCount == 1) Hold(semaphore);
        return 0;
    }

    /// <summary>A loop that asks whether it is cancelled gives a timer its turn that is due: it may be
    /// the time limit.</summary>
    [Before(Core, "System.Threading.CancellationTokenSource", "get_IsCancellationRequested")]
    public static void Poll(object source)
    {
        long now = Environment.TickCount64;
        if (now - polled < Close || firing) return;
        polled = now;
        if (now - Close > soonest) Note();
        if (nextTimer() <= now && Free()) RunOne();
    }
    static long polled;

    const int TimedOut = 258;

    /// <summary>Whose handle is waited for next.</summary>
    static object? waited;
    [Before(Core, "System.Threading.WaitHandle", "WaitOneNoCheck")]
    public static void Waited(object handle, int milliseconds) => waited = handle;

    [Replace(Core, "System.Threading.WaitHandle", "WaitOneCore")]
    public static int One(IntPtr handle, int milliseconds, bool trivial)
    {
        object? of = waited;
        waited = null;
        if (of is Mutex && !Enter(of, milliseconds)) return TimedOut;
        long start = Environment.TickCount64;
        int result;
        while ((result = waitOne(handle, 0, !trivial)) == TimedOut && milliseconds != 0 && Step(start, milliseconds)) { }
        if (of is Semaphore semaphore && result != TimedOut)
        {
            if (waitOne(handle, 0, !trivial) == TimedOut) Hold(semaphore);
            else semaphore.Release();
        }
        return result;
    }

    [Replace(Core, "System.Threading.WaitHandle", "WaitMultipleIgnoringSyncContextCore")]
    public static int Many(ReadOnlySpan<IntPtr> handles, bool all, int milliseconds)
    {
        long start = Environment.TickCount64;
        int result;
        while ((result = waitMany(handles, all, 0)) == TimedOut && milliseconds != 0 && Step(start, milliseconds)) { }
        return result;
    }

    // --- Monitor --------------------------------------------------------------------------------

    sealed class Waiter { public bool Pulsed; }

    static readonly ConditionalWeakTable<object, List<Waiter>> waiters = [];

    [Replace(Core, "System.Threading.Monitor", "ObjWait")]
    public static bool ForPulse(int milliseconds, object locked)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(milliseconds, -1);
        if (!Monitor.IsEntered(locked)) throw new SynchronizationLockException();
        var waiter = new Waiter();
        var list = waiters.GetOrCreateValue(locked);
        list.Add(waiter);
        int times = 0;
        for (; Monitor.IsEntered(locked); times++) Monitor.Exit(locked);
        try
        {
            long start = Environment.TickCount64;
            while (!waiter.Pulsed && Step(start, milliseconds)) { }
        }
        finally
        {
            list.Remove(waiter);
            for (; times > 0; times--) Monitor.Enter(locked);
        }
        return waiter.Pulsed;
    }

    [Before(Core, "System.Threading.Monitor", "ObjPulse")]
    public static void Pulse(object locked) => Signal(locked, 1);

    [Before(Core, "System.Threading.Monitor", "ObjPulseAll")]
    public static void PulseAll(object locked) => Signal(locked, int.MaxValue);

    static void Signal(object locked, int count)
    {
        if (!waiters.TryGetValue(locked, out var list)) return;
        foreach (var waiter in list)
        {
            if (count == 0) break;
            if (waiter.Pulsed) continue;
            waiter.Pulsed = true;
            count--;
        }
    }

    // --- Sleep ----------------------------------------------------------------------------------

    /// <summary>Sleeps inside sleeps, at most: each keeps its frames on the stack.</summary>
    const int Deepest = 200;
    /// <summary>Sleeps that end this close together end in any order elsewhere too.</summary>
    const int Close = 20;

    static void Note()
    {
        if (noted) return;
        noted = true;
        Host.Note("Note: a task goes on longer than the code that waits meanwhile. A page has one thread, so that code goes on only when the task gives way, and what is printed can come in another order than elsewhere. At await Task.Delay it does.\n");
    }

    /// <summary>Tasks and timers go on while something sleeps. One that then sleeps longer holds up what
    /// it runs in, which no order of turns can avoid; the program is told.</summary>
    [Replace(Core, "System.Threading.Thread", "SleepInternal")]
    public static void Sleep(int milliseconds)
    {
        long start = Environment.TickCount64;
        if (milliseconds < 0 ? soonest != long.MaxValue : start + milliseconds - Close > soonest) Note();
        if (!Free())
        {
            if (milliseconds < 0) throw Stuck(Alone);
            Pass(start + milliseconds);
        }
        else if (milliseconds == 0) RunOne();
        else while (Step(start, milliseconds)) { }
    }

    [Replace(Core, "System.Threading.Thread", "Yield")]
    public static bool Yield() => Free() && RunOne();

    // --- The end of an async Main ---------------------------------------------------------------

    [Replace(Core, "System.Runtime.CompilerServices.AsyncHelpers", "HandleAsyncEntryPoint")]
    public static void Main(Task task) => (main = task).GetAwaiter().GetResult();

    [Replace(Core, "System.Runtime.CompilerServices.AsyncHelpers", "HandleAsyncEntryPoint")]
    public static int Main(Task<int> task)
    {
        main = task;
        return task.GetAwaiter().GetResult();
    }

    [Replace(Core, "System.Runtime.CompilerServices.RuntimeFeature", "ThrowIfMultithreadingIsNotSupported")]
    public static void OneThread() => throw new PlatformNotSupportedException(
        "A page gives the program one thread: new Thread(...).Start() does not work here. Task.Run and async do: tasks take turns.");
}
