using System.Collections.Immutable;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;
using Microsoft.CodeAnalysis.Text;

namespace Playground;

/// <summary>Compiles a document as <c>dotnet run</c> compiles the one file of a new console project:
/// the newest C#, nullable references, the implicit <c>using</c>s, a debug build. Unsafe code is
/// allowed, since a page has no project file to allow it in.</summary>
static class Compiler
{
    public const string FileName = "Program.cs";

    public static readonly List<MetadataReference> References = [];
    public static byte[] Image { get; private set; } = [];
    public static byte[] Symbols { get; private set; } = [];

    static readonly string[] symbols = [
        "DEBUG", "TRACE", "NET", "NET11_0", "NETCOREAPP",
        .. Enumerable.Range(5, 7).Select(n => $"NET{n}_0_OR_GREATER"),
        .. new[] { "1_0", "1_1", "2_0", "2_1", "2_2", "3_0", "3_1" }.Select(n => $"NETCOREAPP{n}_OR_GREATER"),
    ];

    public static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest, DocumentationMode.Parse, preprocessorSymbols: symbols);

    public static readonly CSharpCompilationOptions Options = new(
        OutputKind.ConsoleApplication,
        optimizationLevel: OptimizationLevel.Debug,
        nullableContextOptions: NullableContextOptions.Enable,
        allowUnsafe: true,
        concurrentBuild: false,
        warningLevel: 11,
        specificDiagnosticOptions: [new("CS1701", ReportDiagnostic.Suppress), new("CS1702", ReportDiagnostic.Suppress)]);

    /// <summary>What a console project's <c>ImplicitUsings</c> gives.</summary>
    public const string Usings = """
        global using System;
        global using System.Collections.Generic;
        global using System.IO;
        global using System.Linq;
        global using System.Net.Http;
        global using System.Threading;
        global using System.Threading.Tasks;
        """;
    public const string UsingsName = "Program.GlobalUsings.g.cs";

    static readonly SyntaxTree usings = CSharpSyntaxTree.ParseText(SourceText.From(Usings, Encoding.UTF8), ParseOptions, UsingsName);
    static CSharpCompilation? last;

    static CSharpCompilation Compilation(string text)
    {
        // From the last one, so that what the compiler has read of the library stays.
        last ??= CSharpCompilation.Create("Program", [usings], References, Options);
        var before = last.SyntaxTrees.FirstOrDefault(tree => tree != usings);
        if (before != null && before.GetText().ToString() == text) return last;
        var tree = CSharpSyntaxTree.ParseText(SourceText.From(text, Encoding.UTF8), ParseOptions, FileName);
        return last = before == null ? last.AddSyntaxTrees(tree) : last.ReplaceSyntaxTree(before, tree);
    }

    static SemanticModel? model;

    /// <summary>What the compiler knows of the names in a document, from the check of the same text.</summary>
    public static SemanticModel Model(string text)
    {
        var compilation = Compilation(text);
        if (model?.Compilation == compilation) return model;
        return model = compilation.GetSemanticModel(compilation.SyntaxTrees.First(tree => tree != usings));
    }

    static GeneratorDriver? generators;

    /// <summary>The compilation with what the generators of .NET's own library add to it: the code of a
    /// <c>[GeneratedRegex]</c>, and of a <c>[JsonSerializable]</c> context. The SDK's others are for
    /// calls into other languages.</summary>
    static CSharpCompilation Generated(string text, out ImmutableArray<Diagnostic> diagnostics)
    {
        var compilation = Compilation(text);
        diagnostics = [];
        if (!text.Contains("GeneratedRegex") && !text.Contains("JsonSerializable")) return compilation;
        generators ??= CSharpGeneratorDriver.Create(
            [new System.Text.RegularExpressions.Generator.RegexGenerator().AsSourceGenerator(), new System.Text.Json.SourceGeneration.JsonSourceGenerator().AsSourceGenerator()],
            parseOptions: ParseOptions);
        generators = generators.RunGeneratorsAndUpdateCompilation(compilation, out var with, out diagnostics);
        return (CSharpCompilation)with;
    }

    public static string Diagnose(string text)
    {
        var compilation = Generated(text, out var generating);
        return Json.Write(json => Write(json, generating.AddRange(compilation.GetDiagnostics()), 0, false));
    }

    /// <summary>The document with a line before its hidden part, and one after, that number each: the
    /// compiler then counts the reader's lines from their first, in messages, traces and symbols.</summary>
    static string Named(string text, int firstLine)
    {
        if (firstLine <= 0) return text;
        int at = 0;
        for (int line = 0; line < firstLine; line++)
        {
            int end = text.IndexOf('\n', at);
            if (end < 0) return text;
            at = end + 1;
        }
        return $"#line {Playground.Symbols.Hidden + 1} \"{FileName}\"\n{text[..at]}#line 1 \"{FileName}\"\n{text[at..]}";
    }

    /// <summary>The line of the document that is line <paramref name="line"/> of <see cref="Named"/>.</summary>
    public static int InDocument(int line, int firstLine) => firstLine <= 0 ? line : line <= firstLine ? Math.Max(line - 1, 0) : line - 2;

    public static bool Emit(string text, int firstLine, out ImmutableArray<Diagnostic> diagnostics)
    {
        using var image = new MemoryStream();
        using var symbols = new MemoryStream();
        var result = Generated(Named(text, firstLine), out var generating).Emit(image, symbols, options: new EmitOptions(
            debugInformationFormat: DebugInformationFormat.PortablePdb, pdbFilePath: "Program.pdb"));
        diagnostics = generating.AddRange(result.Diagnostics);
        if (!result.Success || generating.Any(found => found.Severity == DiagnosticSeverity.Error)) return false;
        Image = image.ToArray();
        Symbols = symbols.ToArray();
        return true;
    }

    public static string Compile(string text, int firstLine)
    {
        bool done = Emit(text, firstLine, out var diagnostics);
        return Json.Write(json =>
        {
            json.WriteStartObject();
            json.WriteBoolean("ok", done);
            json.WritePropertyName("diagnostics");
            Write(json, diagnostics, firstLine, true);
            json.WriteEndObject();
        });
    }

    /// <summary>Diagnostics in LSP's shape; <paramref name="named"/>, of the text <see cref="Named"/>
    /// made, else of the document itself.</summary>
    static void Write(Utf8JsonWriter json, IEnumerable<Diagnostic> diagnostics, int firstLine, bool named)
    {
        json.WriteStartArray();
        foreach (var found in diagnostics)
        {
            // Hidden: advice for an editor's light bulb. Those of the implicit usings are not the reader's.
            if (found.Severity == DiagnosticSeverity.Hidden || found.IsSuppressed) continue;
            if (found.Location.SourceTree is { } tree && tree.FilePath != FileName) continue;
            var span = found.Location.GetLineSpan().Span;
            int Line(int line) => named ? InDocument(line, firstLine) : line;
            json.Diagnostic((Line(span.Start.Line), span.Start.Character), (Line(span.End.Line), span.End.Character),
                found.Severity switch { DiagnosticSeverity.Error => 1, DiagnosticSeverity.Warning => 2, _ => 3 },
                found.Id, "csharp", found.Id == "CS9298" ? "A playground takes no '#:' directives: its page says which packages there are."
                    : found.GetMessage(System.Globalization.CultureInfo.InvariantCulture));
        }
        json.WriteEndArray();
    }
}
