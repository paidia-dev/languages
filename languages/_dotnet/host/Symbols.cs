using System.Collections.Immutable;
using System.Diagnostics;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Runtime.CompilerServices;

namespace Playground;

/// <summary>The place in the source of each frame of a stack trace. The browser's runtime reads symbols
/// only for a debugger, and then runs programs without its optimizations; .NET's own reader does here.</summary>
public static class Symbols
{
    const string Core = "System.Private.CoreLib";
    const string Frame = "System.Diagnostics.StackFrame";

    /// <summary>The lines a page hides are numbered from here on: F#'s compiler gives a method one file,
    /// also where its code comes from two.</summary>
    public const int Hidden = 1_000_000;

    static Assembly? program;
    static MetadataReader? reader;

    internal static void Load(Assembly of, byte[] symbols)
    {
        program = of;
        reader = MetadataReaderProvider.FromPortablePdbImage(ImmutableArray.Create(symbols)).GetMetadataReader();
    }

    /// <summary>The frames of a <c>new StackTrace()</c>, not of an exception: the runtime does not say at
    /// which instruction they are.</summary>
    static readonly ConditionalWeakTable<StackFrame, object> unplaced = [];

    [Before(Core, Frame, "BuildStackFrame")]
    public static void Unplaced(StackFrame frame, int skipped, bool withFile) => unplaced.Add(frame, frame);

    [UnsafeAccessor(UnsafeAccessorKind.Field, Name = "_method")]
    static extern ref MethodBase? Called(StackFrame frame);

    /// <summary>The method of a frame, without the types a generic one was called with, as .NET has it
    /// elsewhere.</summary>
    [Replace(Core, Frame, "GetMethod")]
    public static MethodBase? Method(StackFrame frame)
    {
        var method = Called(frame);
        bool generic = method is { IsGenericMethod: true } or { DeclaringType.IsGenericType: true };
        return generic ? method!.Module.ResolveMethod(method.MetadataToken) : method;
    }

    static SequencePoint? Find(StackFrame frame)
    {
        if (reader == null || unplaced.TryGetValue(frame, out _) || frame.GetMethod() is not { } method || method.Module.Assembly != program) return null;
        SequencePoint? found = null;
        foreach (var point in reader.GetMethodDebugInformation(MetadataTokens.MethodDefinitionHandle(method.MetadataToken & 0xffffff)).GetSequencePoints())
        {
            if (point.Offset > frame.GetILOffset() && found != null) break;
            if (!point.IsHidden) found = point;
        }
        return found;
    }

    [Replace(Core, Frame, "GetFileName")]
    public static string? FileName(StackFrame frame) =>
        Find(frame) is not { } point ? null
        : point.StartLine > Hidden ? "hidden code"
        : Path.GetFileName(reader!.GetString(reader.GetDocument(point.Document).Name));

    [Replace(Core, Frame, "GetFileLineNumber")]
    public static int Line(StackFrame frame) => Find(frame)?.StartLine % Hidden ?? 0;

    [Replace(Core, Frame, "GetFileColumnNumber")]
    public static int Column(StackFrame frame) => Find(frame)?.StartColumn ?? 0;
}
