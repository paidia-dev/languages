using System.Collections.Immutable;
using System.Composition.Hosting;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Completion;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Formatting;
using Microsoft.CodeAnalysis.Host.Mef;
using Microsoft.CodeAnalysis.QuickInfo;
using Microsoft.CodeAnalysis.Tags;
using Microsoft.CodeAnalysis.Text;

namespace Playground;

/// <summary>Hover, definitions, completion, signatures and formatting from Roslyn's own services for editors, which
/// work on a project in memory. Of those services the build keeps the ones named in ../trim.xml.</summary>
static class Editor
{
    /// <summary>The parts of the services, as ../parts lists them.</summary>
    public static string Parts = "";
    static AdhocWorkspace? workspace;
    static DocumentId? id;

    static Document Open(string text)
    {
        if (workspace == null)
        {
            var parts = Parts.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(part => part.Split(' '))
                .Select(part => Assembly.Load(part[0]).GetType(part[1], throwOnError: true)!);
            workspace = new AdhocWorkspace(MefHostServices.Create(new ContainerConfiguration().WithParts(parts).CreateContainer()));
            var project = workspace.AddProject(ProjectInfo.Create(
                ProjectId.CreateNewId(), VersionStamp.Default, "Program", "Program", LanguageNames.CSharp,
                metadataReferences: Compiler.References, parseOptions: Compiler.ParseOptions, compilationOptions: Compiler.Options));
            workspace.AddDocument(project.Id, Compiler.UsingsName, SourceText.From(Compiler.Usings));
            id = workspace.AddDocument(project.Id, Compiler.FileName, SourceText.From("")).Id;
        }
        return workspace.CurrentSolution.WithDocumentText(id!, SourceText.From(text)).GetDocument(id!)!;
    }

    static int Offset(SourceText text, int line, int character)
    {
        if (line >= text.Lines.Count) return text.Length;
        var at = text.Lines[line];
        return Math.Min(at.Start + character, at.End);
    }

    static (int, int) Place(SourceText text, int offset)
    {
        var at = text.Lines.GetLinePosition(offset);
        return (at.Line, at.Character);
    }

    // --- Hover ----------------------------------------------------------------------------------

    /// <summary>Markdown, or <c>null</c>.</summary>
    public static async Task<string> Hover(string text, int line, int character)
    {
        var document = Open(text);
        var source = await document.GetTextAsync();
        var info = await QuickInfoService.GetService(document)!.GetQuickInfoAsync(document, Offset(source, line, character));
        if (info == null || info.Sections.IsEmpty) return "null";
        var markdown = new StringBuilder();
        foreach (var section in info.Sections)
        {
            string said = section.Text.Trim();
            if (said == "") continue;
            if (markdown.Length > 0) markdown.Append("\n\n");
            if (section.Kind == QuickInfoSectionKinds.Description) markdown.Append("```csharp\n").Append(said).Append("\n```");
            else markdown.Append(Plain(said));
        }
        return Json.Write(json => json.WriteStringValue(markdown.ToString()));
    }

    /// <summary>Text as Markdown that shows it as it is, its line breaks too.</summary>
    static string Plain(string text)
    {
        var plain = new StringBuilder();
        foreach (char c in text.Replace("\r", ""))
        {
            if (c == '\n') plain.Append("  ");
            else if ("\\`*_{}[]<>#|~".Contains(c)) plain.Append('\\');
            plain.Append(c);
        }
        return plain.ToString();
    }

    // --- Definitions ----------------------------------------------------------------------------

    /// <summary>The ranges at which the document declares the name at a place.</summary>
    public static async Task<string> Definition(string text, int line, int character)
    {
        var document = Open(text);
        var source = await document.GetTextAsync();
        int position = Offset(source, line, character);
        var root = (await document.GetSyntaxRootAsync())!;
        var token = root.FindToken(position);
        // A cursor behind a name is on it too.
        if (!token.IsKind(SyntaxKind.IdentifierToken) && position > 0) token = root.FindToken(position - 1);
        if (!token.IsKind(SyntaxKind.IdentifierToken) || token.Parent == null) return "[]";
        var model = (await document.GetSemanticModelAsync())!;
        var info = model.GetSymbolInfo(token.Parent);
        var symbol = info.Symbol ?? info.CandidateSymbols.FirstOrDefault() ?? model.GetDeclaredSymbol(token.Parent);
        var places = symbol?.Locations.Where(place => place.SourceTree == root.SyntaxTree) ?? [];
        return Json.Write(json =>
        {
            json.WriteStartArray();
            foreach (var place in places)
            {
                json.WriteStartObject();
                json.Range("range", Place(source, place.SourceSpan.Start), Place(source, place.SourceSpan.End));
                json.WriteEndObject();
            }
            json.WriteEndArray();
        });
    }

    // --- Completion -----------------------------------------------------------------------------

    /// <summary>The largest number of items whose edit is not just their name (an <c>override</c> with its
    /// body) that are asked for it: each takes the compiler a moment.</summary>
    const int Edits = 30;

    public static async Task<string> Complete(string text, int line, int character)
    {
        var document = Open(text);
        var source = await document.GetTextAsync();
        int position = Offset(source, line, character);
        var service = CompletionService.GetService(document)!;
        var list = await service.GetCompletionsAsync(document, position);
        // What the reader has typed of the word narrows the list, which else is all of .NET.
        string typed = source.ToString(TextSpan.FromBounds(Math.Min(list.Span.Start, position), position));
        var items = list.ItemsList.Where(item => Holds(item.FilterText, typed)).ToList();
        var edits = new Dictionary<CompletionItem, TextChange>();
        foreach (var item in items.Where(item => item.IsComplexTextEdit).Take(Edits))
            edits[item] = (await service.GetChangeAsync(document, item)).TextChange;
        return Json.Write(json =>
        {
            json.WriteStartArray();
            foreach (var item in items)
            {
                if (item.IsComplexTextEdit && !edits.ContainsKey(item)) continue;
                var change = item.IsComplexTextEdit ? edits[item] : new TextChange(list.Span,
                    item.Properties.TryGetValue("InsertionText", out var insert) ? insert : item.DisplayText);
                json.WriteStartObject();
                json.WriteString("label", item.DisplayTextPrefix + item.DisplayText + item.DisplayTextSuffix);
                json.WriteNumber("kind", Kind(item.Tags));
                if (item.InlineDescription != "") json.WriteString("detail", item.InlineDescription);
                json.WriteString("filterText", item.FilterText);
                json.WriteString("sortText", item.SortText);
                json.WriteStartObject("textEdit");
                json.Range("range", Place(source, change.Span.Start), Place(source, change.Span.End));
                json.WriteString("newText", change.NewText);
                json.WriteEndObject();
                json.WriteEndObject();
            }
            json.WriteEndArray();
        });
    }

    /// <summary>Whether a name has the letters typed, in their order: what an editor's own search keeps.</summary>
    static bool Holds(string name, string typed)
    {
        int at = 0;
        foreach (char c in name)
            if (at < typed.Length && char.ToUpperInvariant(c) == char.ToUpperInvariant(typed[at])) at++;
        return at == typed.Length;
    }

    /// <summary>LSP's kind of an item.</summary>
    static int Kind(ImmutableArray<string> tags)
    {
        foreach (var tag in tags)
        {
            int kind = tag switch
            {
                WellKnownTags.Method or WellKnownTags.ExtensionMethod => 2,
                WellKnownTags.Field => 5,
                WellKnownTags.Local or WellKnownTags.Parameter or WellKnownTags.RangeVariable => 6,
                WellKnownTags.Class or WellKnownTags.Delegate => 7,
                WellKnownTags.Interface => 8,
                WellKnownTags.Namespace => 9,
                WellKnownTags.Property => 10,
                WellKnownTags.Enum => 13,
                WellKnownTags.Keyword => 14,
                WellKnownTags.Snippet => 15,
                WellKnownTags.EnumMember => 20,
                WellKnownTags.Constant => 21,
                WellKnownTags.Structure => 22,
                WellKnownTags.Event => 23,
                WellKnownTags.Operator => 24,
                WellKnownTags.TypeParameter => 25,
                _ => 0,
            };
            if (kind > 0) return kind;
        }
        return 1;
    }

    // --- Signatures -----------------------------------------------------------------------------

    static readonly SymbolDisplayFormat shown = SymbolDisplayFormat.MinimallyQualifiedFormat;

    /// <summary>LSP's signature help for the call around a place, or <c>null</c>.</summary>
    public static async Task<string> Signature(string text, int line, int character)
    {
        var document = Open(text);
        var source = await document.GetTextAsync();
        int position = Offset(source, line, character);
        var root = (await document.GetSyntaxRootAsync())!;
        var arguments = root.FindToken(Math.Max(position - 1, 0)).Parent?.AncestorsAndSelf().OfType<BaseArgumentListSyntax>()
            .FirstOrDefault(list => list.SpanStart < position && (position < list.Span.End || list.GetLastToken(includeZeroWidth: true).IsMissing));
        if (arguments?.Parent == null) return "null";
        var model = (await document.GetSemanticModelAsync())!;
        var found = arguments.Parent switch
        {
            InvocationExpressionSyntax call => model.GetMemberGroup(call.Expression).AddRange(Invoked(model, call)),
            ElementAccessExpressionSyntax element => model.GetIndexerGroup(element.Expression).CastArray<ISymbol>(),
            BaseObjectCreationExpressionSyntax made => Constructors(model, model.GetTypeInfo(made).Type, position),
            ConstructorInitializerSyntax initializer => model.GetMemberGroup(initializer),
            PrimaryConstructorBaseTypeSyntax @base => Constructors(model, model.GetTypeInfo(@base.Type).Type, position),
            _ => [],
        };
        if (found.IsEmpty) return "null";
        int argument = arguments.Arguments.GetSeparators().Count(comma => comma.SpanStart < position);
        var chosen = model.GetSymbolInfo(arguments.Parent).Symbol;
        int active = chosen == null ? -1 : found.IndexOf(chosen, SymbolEqualityComparer.Default);
        if (active < 0) active = Math.Max(0, found.ToList().FindIndex(symbol => Parameters(symbol).Length > argument || Parameters(symbol).LastOrDefault()?.IsParams == true));
        return Json.Write(json =>
        {
            json.WriteStartObject();
            json.WriteStartArray("signatures");
            foreach (var symbol in found)
            {
                json.Signature(
                    symbol.ToMinimalDisplayString(model, position, shown),
                    Parameters(symbol).Select(one => one.ToMinimalDisplayString(model, position, shown)),
                    Docs.Markdown(symbol.GetDocumentationCommentXml() ?? ""));
            }
            json.WriteEndArray();
            json.WriteNumber("activeSignature", active);
            int last = Parameters(found[active]).Length - 1;
            json.WriteNumber("activeParameter", last >= 0 && Parameters(found[active])[last].IsParams ? Math.Min(argument, last) : argument);
            json.WriteEndObject();
        });
    }

    /// <summary>The <c>Invoke</c> of a delegate that is called.</summary>
    static ImmutableArray<ISymbol> Invoked(SemanticModel model, InvocationExpressionSyntax call) =>
        model.GetTypeInfo(call.Expression).Type is INamedTypeSymbol { DelegateInvokeMethod: { } invoke } ? [invoke] : [];

    static ImmutableArray<ISymbol> Constructors(SemanticModel model, ITypeSymbol? type, int position) =>
        type is INamedTypeSymbol named ? [.. named.InstanceConstructors.Where(one => model.IsAccessible(position, one))] : [];

    static ImmutableArray<IParameterSymbol> Parameters(ISymbol symbol) => symbol switch
    {
        IMethodSymbol method => method.Parameters,
        IPropertySymbol property => property.Parameters,
        _ => [],
    };

    // --- Formatting -----------------------------------------------------------------------------

    /// <summary>LSP's edits that lay the document out as <c>dotnet format</c> does by default.</summary>
    public static async Task<string> Format(string text)
    {
        var document = Open(text);
        var source = await document.GetTextAsync();
        var formatted = await Formatter.FormatAsync(document);
        var changes = await formatted.GetTextChangesAsync(document);
        return Json.Write(json =>
        {
            json.WriteStartArray();
            foreach (var change in changes)
            {
                json.WriteStartObject();
                json.Range("range", Place(source, change.Span.Start), Place(source, change.Span.End));
                json.WriteString("newText", change.NewText);
                json.WriteEndObject();
            }
            json.WriteEndArray();
        });
    }
}
