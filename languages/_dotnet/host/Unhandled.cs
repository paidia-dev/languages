using System.Diagnostics;
using System.Runtime.ExceptionServices;
using System.Text;

namespace Playground;

/// <summary>
/// The ends of a program that fails, each with .NET's own words. For an exception that nothing in the
/// program catches, .NET says so where it is thrown and only then runs the <c>finally</c> blocks it
/// passes, so <see cref="Report"/> is for the filter of a <c>catch</c>, and <see cref="End"/> for its
/// block.
/// </summary>
[StackTraceHidden]
public static class Unhandled
{
    /// <summary>What .NET exits with then: 128 and SIGABRT's number.</summary>
    const int Aborted = 134;

    /// <summary>The frames printed of a stack that overflowed.</summary>
    const int Deepest = 10;

    // Made before they are needed: then there may be no memory to make them.
    static readonly byte[] noMemory = Encoding.UTF8.GetBytes(
        "Out of memory. A page can give .NET 2 GB in all, for its own needs too.\n");
    static byte[]? reserve = new byte[1 << 20];

    internal static bool Report(Exception exception)
    {
        if (exception is OutOfMemoryException) return true;
        ExceptionHandling.RaiseAppDomainUnhandledExceptionEvent(exception);
        Terminal.Error($"Unhandled exception. {Trace(exception.ToString())}\n");
        return true;
    }

    /// <summary>Ends the program without the handlers of its end.</summary>
    internal static void End(Exception? exception = null)
    {
        if (exception is OutOfMemoryException)
        {
            reserve = null;
            GC.Collect();
            Terminal.Error(noMemory);
        }
        else if (exception is StackOverflowException)
        {
            var frames = Trace(exception.StackTrace ?? "").Split('\n');
            Terminal.Error($"Stack overflow.\n{string.Join('\n', frames.Take(Deepest))}\n");
            if (frames.Length > Deepest) Terminal.Error($"   and {frames.Length - Deepest} more\n");
        }
        Host.Over(Aborted);
        Environment.Exit(Aborted);
    }

    /// <summary>The text of a trace as .NET has it elsewhere: without the frames of this host, of what
    /// waits for an async Main and of what finds that an assertion fails.</summary>
    static string Trace(string text) => string.Join('\n', text.Split('\n').Where(line =>
        !line.StartsWith("   at Playground.")
        && !line.StartsWith("   at System.Runtime.CompilerServices.AsyncHelpers.")
        && !line.StartsWith("   at System.Environment.FailFast(")
        && !line.StartsWith("   at System.Diagnostics.Debug")));

    [Replace("System.Private.CoreLib", "System.Environment", "FailFast")]
    public static void FailFast(string? message, Exception? exception, string? source)
    {
        // For an assertion the message holds the trace.
        string trace = source == null ? $"{new StackTrace(1)}" : "";
        string because = exception == null || source != null ? "" : $"\n{exception}";
        Terminal.Error($"Process terminated.\n{(source == null ? "" : $"{source}\n")}{Trace($"{message?.TrimEnd()}\n{trace.TrimEnd()}".TrimEnd() + because)}\n");
        End();
    }
}
