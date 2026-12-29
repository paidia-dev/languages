using System.Runtime.InteropServices.JavaScript;
using System.Text.Json;

namespace Playground;

/// <summary>
/// What the package's workers call of ./Compiler.fs. Answers are JSON in the protocol's shapes, with
/// positions of the document, which holds a page's hidden lines too.
/// </summary>
public static partial class Server
{
    static byte[] image = [], symbols = [];

    [JSExport]
    internal static void Reference(string name, byte[] bytes)
    {
        Depth.Begin();
        Compiler.reference(name, bytes);
    }

    [JSExport]
    internal static async Task<string> Diagnose(string text)
    {
        var found = await Compiler.diagnose(text);
        return Json.Write(json => Write(json, found));
    }

    /// <summary>Compiles the document for a run: its diagnostics, and whether <see cref="Image"/> and
    /// <see cref="Symbols"/> now hold the program.</summary>
    [JSExport]
    internal static async Task<string> Compile(string text, int firstLine)
    {
        (var found, image, symbols) = await Compiler.compile(text, firstLine);
        return Json.Write(json =>
        {
            json.WriteStartObject();
            json.WriteBoolean("ok", image.Length > 0);
            json.WritePropertyName("diagnostics");
            Write(json, found);
            json.WriteEndObject();
        });
    }

    [JSExport] internal static byte[] Image() => image;
    [JSExport] internal static byte[] Symbols() => symbols;

    [JSExport]
    internal static async Task<string> Listing(string text, int firstLine)
    {
        string compiled = await Compile(text, firstLine);
        return image.Length == 0 ? compiled : Il.Listing(image, symbols, firstLine);
    }

    /// <summary>The types the compiler inferred, or <c>null</c> for a document with errors.</summary>
    [JSExport]
    internal static async Task<string> Types(string text)
    {
        string signature = await Compiler.signature(text);
        return Json.Write(json => { if (signature == "") json.WriteNullValue(); else json.WriteStringValue(signature); });
    }

    [JSExport]
    internal static async Task<string> Hover(string text, int line, int character)
    {
        var entries = await Compiler.hover(text, line, character);
        if (entries.Length == 0) return "null";
        var said = entries.Select(entry => $"```fsharp\n{entry.Signature}\n```\n\n{Docs.Markdown(entry.Documentation)}".TrimEnd());
        return Json.Write(json => json.WriteStringValue(string.Join("\n\n---\n\n", said)));
    }

    /// <summary>The ranges at which the document declares the name at a place.</summary>
    [JSExport]
    internal static async Task<string> Definition(string text, int line, int character) =>
        Ranges(await Compiler.definition(text, line, character));

    /// <summary>The ranges at which the document has what the name at a place stands for.</summary>
    [JSExport]
    internal static async Task<string> References(string text, int line, int character, bool declared) =>
        Ranges(await Compiler.uses(text, line, character, declared));

    /// <summary>The range of the name at a place, or none where it cannot be renamed.</summary>
    [JSExport]
    internal static async Task<string> PrepareRename(string text, int line, int character) =>
        Ranges(await Compiler.renameable(text, line, character));

    [JSExport]
    internal static async Task<string> Rename(string text, int line, int character, string name)
    {
        var (places, refused) = await Compiler.rename(text, line, character, name);
        return refused == "" ? Ranges(places, name) : $"\"{refused}\"";
    }

    static string Ranges(Compiler.Place[] places, string? text = null) =>
        Json.Edits(places.Select(at => ((at.StartLine, at.Start), (at.EndLine, at.End), text)));

    [JSExport]
    internal static async Task<string> Complete(string text, int line, int character)
    {
        var (start, items) = await Compiler.complete(text, line, character);
        return Json.Write(json =>
        {
            json.WriteStartArray();
            foreach (var item in items)
            {
                json.WriteStartObject();
                json.WriteString("label", item.Label);
                json.WriteNumber("kind", item.Kind);
                json.WriteStartObject("textEdit");
                json.Range("range", (line, start), (line, character));
                json.WriteString("newText", item.Insert);
                json.WriteEndObject();
                json.WriteEndObject();
            }
            json.WriteEndArray();
        });
    }

    [JSExport]
    internal static async Task<string> Signature(string text, int line, int character)
    {
        var call = await Compiler.call(text, line, character);
        if (call.Overloads.Length == 0) return "null";
        return Json.Write(json =>
        {
            json.WriteStartObject();
            json.WriteStartArray("signatures");
            foreach (var one in call.Overloads) json.Signature(one.Label, one.Parameters, Docs.Markdown(one.Documentation));
            json.WriteEndArray();
            json.WriteNumber("activeSignature", call.Active);
            json.WriteNumber("activeParameter", call.Argument);
            json.WriteEndObject();
        });
    }

    static void Write(Utf8JsonWriter json, Compiler.Found[] found)
    {
        json.WriteStartArray();
        foreach (var one in found)
            json.Diagnostic((one.At.StartLine, one.At.Start), (one.At.EndLine, one.At.End), one.Severity, one.Code, "fsharp", one.Message);
        json.WriteEndArray();
    }
}
