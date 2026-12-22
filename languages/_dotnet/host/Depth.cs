namespace Playground;

/// <summary>
/// How much stack is left, for <c>RuntimeHelpers.EnsureSufficientExecutionStack</c>: the compilers ask
/// it to refuse a program that is nested too deeply, and else end on one. The browser's runtime asks
/// the browser's own stack, but its interpreter keeps the frames on another, of 1 MB.
/// </summary>
public static unsafe class Depth
{
    const int Size = 1024 * 1024;

    /// <summary>What has to be left, as elsewhere in .NET.</summary>
    const int Enough = 128 * 1024;

    static nint start;

    /// <summary>Called near the bottom of the stack, before any use.</summary>
    public static void Begin()
    {
        int here;
        if (start == 0) start = (nint)(&here);
    }

    [Replace("System.Private.CoreLib", "System.Runtime.CompilerServices.RuntimeHelpers", "SufficientExecutionStack")]
    public static bool Sufficient()
    {
        int here;
        return start == 0 || (nint)(&here) - start < Size - Enough;
    }
}
