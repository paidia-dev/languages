using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Playground;

/// <summary>Writes one JSON value as text.</summary>
static class Json
{
    static readonly JsonWriterOptions options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static string Write(Action<Utf8JsonWriter> write)
    {
        using var stream = new MemoryStream();
        using (var json = new Utf8JsonWriter(stream, options)) write(json);
        return Encoding.UTF8.GetString(stream.GetBuffer(), 0, (int)stream.Length);
    }

    /// <summary>LSP's text edits, or its ranges as <c>{ range }</c> where they have no new text.</summary>
    public static string Edits(IEnumerable<((int, int) Start, (int, int) End, string? Text)> edits) => Write(json =>
    {
        json.WriteStartArray();
        foreach (var (start, end, text) in edits)
        {
            json.WriteStartObject();
            json.Range("range", start, end);
            if (text != null) json.WriteString("newText", text);
            json.WriteEndObject();
        }
        json.WriteEndArray();
    });

    /// <summary>The items of a completion, and whether a type can stand there (../imports.ts).</summary>
    public static string Completion(bool hasTypes, Action<Utf8JsonWriter> items) => Write(json =>
    {
        json.WriteStartObject();
        json.WriteBoolean("hasTypes", hasTypes);
        json.WriteStartArray("items");
        items(json);
        json.WriteEndArray();
        json.WriteEndObject();
    });

    /// <summary>Whether LSP's kind of an item is that of a class, an interface, an enum or a struct.</summary>
    public static bool IsType(int kind) => kind is 7 or 8 or 13 or 22;

    /// <summary>An LSP range as the property <c>range</c>.</summary>
    public static void Range(this Utf8JsonWriter json, string name, (int Line, int Character) start, (int Line, int Character) end)
    {
        json.WriteStartObject(name);
        Position(json, "start", start);
        Position(json, "end", end);
        json.WriteEndObject();
    }

    /// <summary>An LSP diagnostic.</summary>
    public static void Diagnostic(this Utf8JsonWriter json, (int, int) start, (int, int) end, int severity, string code, string source, string message)
    {
        json.WriteStartObject();
        json.Range("range", start, end);
        json.WriteNumber("severity", severity);
        json.WriteString("code", code);
        json.WriteString("source", source);
        json.WriteString("message", message);
        json.WriteEndObject();
    }

    /// <summary>One signature of LSP's signature help.</summary>
    public static void Signature(this Utf8JsonWriter json, string label, IEnumerable<string> parameters, string documentation)
    {
        json.WriteStartObject();
        json.WriteString("label", label);
        if (documentation != "")
        {
            json.WriteStartObject("documentation");
            json.WriteString("kind", "markdown");
            json.WriteString("value", documentation);
            json.WriteEndObject();
        }
        json.WriteStartArray("parameters");
        foreach (string parameter in parameters)
        {
            json.WriteStartObject();
            json.WriteString("label", parameter);
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteEndObject();
    }

    static void Position(Utf8JsonWriter json, string name, (int Line, int Character) at)
    {
        json.WriteStartObject(name);
        json.WriteNumber("line", at.Line);
        json.WriteNumber("character", at.Character);
        json.WriteEndObject();
    }
}
