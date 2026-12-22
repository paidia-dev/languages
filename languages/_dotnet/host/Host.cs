using System.Reflection;
using System.Runtime.InteropServices.JavaScript;

namespace Playground;

/// <summary>
/// Runs the reader's program, the assembly <c>Program</c>, as the <c>dotnet</c> command does: its
/// entry point on the main thread, then the handlers of the process's end, then the exit. The runtime
/// it is in is made for this run and ends with it (../runtime.ts).
/// </summary>
[System.Diagnostics.StackTraceHidden]
public static partial class Host
{
    /// <summary>The page shows what was printed; the program computes on or waits.</summary>
    [JSImport("flush", "playground")]
    internal static partial void Flush();

    /// <summary>Tells the reader what a page makes different of this run.</summary>
    [JSImport("note", "playground")]
    internal static partial void Note(string text);

    /// <summary>The run is over: nothing that is printed from here on is the program's.</summary>
    [JSImport("over", "playground")]
    internal static partial void Over(int code);

    /// <summary>The program ends by its own will, and not because the runtime failed.</summary>
    [JSImport("leaving", "playground")]
    static partial void Leaving();

    [Before("System.Private.CoreLib", "System.AppContext", "OnProcessExit")]
    public static void Exiting() => Leaving();

    [JSExport]
    internal static void Run(string[] arguments, byte[] input, byte[] symbols)
    {
        Depth.Begin();
        Waits.Begin();
        Terminal.Input = input;
        Host.arguments = arguments;
        var program = Assembly.Load("Program");
        Assembly.SetEntryAssembly(program);
        Symbols.Load(program, symbols);
        Program = program;
        Finish(() => Call(program.EntryPoint!, arguments));
    }

    static Assembly Program = null!;
    static string[] arguments = [];

    [Replace("System.Private.CoreLib", "System.Environment", "GetCommandLineArgs")]
    public static string[] Arguments() => ["/Program.dll", .. arguments];

    /// <summary>The end of a program whose async Main has completed.</summary>
    internal static void Finish(Task main) => Finish(() =>
    {
        main.GetAwaiter().GetResult();
        return main is Task<int> task ? task.Result : Environment.ExitCode;
    });

    static void Finish(Func<int> main)
    {
        int code = 0;
        try { code = main(); }
        catch (StackOverflowException e) { Unhandled.End(e); } // A filter finds no stack to run on.
        catch (Exception e) when (Unhandled.Report(e)) { Unhandled.End(e); }
        int left = Waits.NotStarted(Program);
        if (left > 0) Note($"{(left == 1 ? "A task was" : $"{left} tasks were")} not run before the program ended. A page has one thread: tasks run while Main waits for them.\n");
        Environment.Exit(code);
    }

    /// <summary>Calls the entry point through a delegate: between it and this frame there is no code of
    /// the runtime, at which an exception would stop and run the program's <c>finally</c> blocks before
    /// <see cref="Unhandled"/> hears of it.</summary>
    static int Call(MethodInfo main, string[] arguments)
    {
        bool takes = main.GetParameters().Length > 0;
        if (main.ReturnType == typeof(int))
            return takes ? main.CreateDelegate<Func<string[], int>>()(arguments) : main.CreateDelegate<Func<int>>()();
        if (takes) main.CreateDelegate<Action<string[]>>()(arguments);
        else main.CreateDelegate<Action>()();
        return Environment.ExitCode;
    }
}
