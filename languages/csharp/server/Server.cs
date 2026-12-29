using System.Collections.Immutable;
using System.Runtime.InteropServices.JavaScript;
using Microsoft.CodeAnalysis;

namespace Playground;

/// <summary>
/// The C# compiler as the package's workers call it. Answers are JSON in the protocol's shapes, with
/// positions of the document, which holds a page's hidden lines too.
/// </summary>
public static partial class Server
{
    [JSExport]
    internal static void Reference(string name, byte[] image)
    {
        Depth.Begin();
        Compiler.References.Add(MetadataReference.CreateFromImage(ImmutableArray.Create(image), documentation: new Documentation(), filePath: name));
    }

    [JSExport]
    internal static void Services(string parts) => Editor.Parts = parts;

    [JSExport]
    internal static string Diagnose(string text) => Compiler.Diagnose(text);

    /// <summary>Compiles the document for a run: its diagnostics, and whether <see cref="Image"/> and
    /// <see cref="Symbols"/> now hold the program.</summary>
    [JSExport]
    internal static Task<string> Compile(string text, int firstLine) => Work(() => Compiler.Compile(text, firstLine));

    [JSExport] internal static byte[] Image() => Compiler.Image;
    [JSExport] internal static byte[] Symbols() => Compiler.Symbols;

    [JSExport]
    internal static Task<string> Listing(string text, int firstLine) => Work(() =>
    {
        string compiled = Compiler.Compile(text, firstLine);
        return compiled.StartsWith("{\"ok\":true") ? Il.Listing(Compiler.Image, Compiler.Symbols, firstLine) : compiled;
    });

    [JSExport]
    internal static Task<string> Hover(string text, int line, int character) => Work(() => Editor.Hover(text, line, character));

    [JSExport]
    internal static Task<string> Definition(string text, int line, int character) => Work(() => Editor.Definition(text, line, character));

    [JSExport]
    internal static Task<string> References(string text, int line, int character, bool declared) => Work(() => Editor.References(text, line, character, declared));

    [JSExport]
    internal static Task<string> PrepareRename(string text, int line, int character) => Work(() => Editor.PrepareRename(text, line, character));

    [JSExport]
    internal static Task<string> Rename(string text, int line, int character, string name) => Work(() => Editor.Rename(text, line, character, name));

    [JSExport]
    internal static Task<string> Complete(string text, int line, int character) => Work(() => Editor.Complete(text, line, character));

    [JSExport]
    internal static Task<string> Signature(string text, int line, int character) => Work(() => Editor.Signature(text, line, character));

    [JSExport]
    internal static Task<string> Format(string text) => Work(() => Editor.Format(text));

    /// <summary>Runs work as a task: on this one thread a task may wait for one it started, which a
    /// call from JavaScript may not.</summary>
    static Task<string> Work(Func<string> work) => Task.Run(work);
    static Task<string> Work(Func<Task<string>> work) => Task.Run(work);
}

/// <summary>.NET's own documentation, which the worker holds as text.</summary>
sealed class Documentation : DocumentationProvider
{
    protected override string GetDocumentationForSymbol(string id, System.Globalization.CultureInfo culture, CancellationToken cancelled)
    {
        string found = Docs.Find(id);
        return found == "" ? "" : $"<member name=\"{id}\">{found}</member>";
    }
    public override bool Equals(object? other) => other is Documentation;
    public override int GetHashCode() => 1;
}
