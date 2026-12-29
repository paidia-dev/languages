using System.Collections.Immutable;
using System.Composition.Hosting;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Completion;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.FindSymbols;
using Microsoft.CodeAnalysis.Formatting;
using Microsoft.CodeAnalysis.Host.Mef;
using Microsoft.CodeAnalysis.QuickInfo;
using Microsoft.CodeAnalysis.Rename;
using Microsoft.CodeAnalysis.Tags;
using Microsoft.CodeAnalysis.Text;

namespace Playground;

/// <summary>Hover, definitions, references, rename, completion, signatures and formatting from Roslyn's own services
/// for editors, which work on a project in memory. Of those services the build keeps the ones named in
/// ../trim.xml.</summary>
static class Editor
{
    /// <summary>The parts of the services, as ../parts lists them.</summary>
    public static string Parts = "";
    static Document? open;

    /// <summary>The document that was asked about last; at first it is empty.</summary>
    static Document Opened()
    {
        if (open == null)
        {
            var parts = Parts.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(part => part.Split(' '))
                .Select(part => Assembly.Load(part[0]).GetType(part[1], throwOnError: true)!);
            var workspace = new AdhocWorkspace(MefHostServices.Create(new ContainerConfiguration().WithParts(parts).CreateContainer()));
            var project = workspace.AddProject(ProjectInfo.Create(
                ProjectId.CreateNewId(), VersionStamp.Default, "Program", "Program", LanguageNames.CSharp,
                metadataReferences: Compiler.References, parseOptions: Compiler.ParseOptions, compilationOptions: Compiler.Options));
            workspace.AddDocument(project.Id, Compiler.UsingsName, SourceText.From(Compiler.Usings));
            open = workspace.AddDocument(project.Id, Compiler.FileName, SourceText.From(""));
        }
        return open;
    }

    static Document Open(string text)
    {
        // The same document for the same text: it keeps what the compiler has found out about it.
        var last = Opened();
        return last.TryGetText(out var before) && before.ToString() == text ? last : open = last.WithText(SourceText.From(text));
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

    // --- Names ----------------------------------------------------------------------------------

    /// <summary>The name at a place, and what it stands for. A cursor behind a name is on it too.</summary>
    static async Task<(SyntaxToken Name, ISymbol? Symbol)> Named(SemanticModel model, int position)
    {
        var root = await model.SyntaxTree.GetRootAsync();
        var name = root.FindToken(position, findInsideTrivia: true);
        if (!name.IsKind(SyntaxKind.IdentifierToken) && position > 0) name = root.FindToken(position - 1, findInsideTrivia: true);
        return (name, name.Span.IntersectsWith(position) ? await Meaning(model, name) : null);
    }

    /// <summary>What a name stands for: a type also where its constructor is called.</summary>
    static async Task<ISymbol?> Meaning(SemanticModel model, SyntaxToken name)
    {
        if (!name.IsKind(SyntaxKind.IdentifierToken)) return null;
        var symbol = await SymbolFinder.FindSymbolAtPositionAsync(model, name.SpanStart, Opened().Project.Solution.Workspace);
        // Of `a` in `(a, b)`, `new { a }` and `operator a`: not the part, or the operator, that gets its name from it.
        if (name.Parent is IdentifierNameSyntax { Parent: not (NameColonSyntax or NameEqualsSyntax) } used && symbol != null && Declares(name, symbol))
            symbol = model.GetSymbolInfo(used).Symbol ?? symbol;
        return symbol is IMethodSymbol { MethodKind: MethodKind.Constructor or MethodKind.StaticConstructor or MethodKind.Destructor } ? symbol.ContainingType : symbol;
    }

    /// <summary>A <c>var</c>, which stands for a type but does not name it.</summary>
    static bool IsVar(SyntaxToken name, ISymbol symbol) => name.Parent is IdentifierNameSyntax { IsVar: true } && symbol.Name != "var";

    /// <summary>What a symbol goes back to: the members it overrides or implements that do so for none themselves,
    /// the property that a record makes of a parameter, or itself.</summary>
    static IEnumerable<ISymbol> Origins(ISymbol symbol)
    {
        symbol = ((symbol as IMethodSymbol)?.ReducedFrom ?? symbol).OriginalDefinition;
        if (symbol is IParameterSymbol { ContainingSymbol.ContainingType: { IsRecord: true } record } &&
            record.GetMembers(symbol.Name).FirstOrDefault(one => one.Locations.SequenceEqual(symbol.Locations)) is { } made) symbol = made;
        ISymbol? overridden = symbol switch
        {
            IMethodSymbol method => method.OverriddenMethod,
            IPropertySymbol property => property.OverriddenProperty,
            IEventSymbol @event => @event.OverriddenEvent,
            _ => null,
        };
        if (overridden != null) return Origins(overridden);
        if (symbol is not (IMethodSymbol or IPropertySymbol or IEventSymbol) || symbol.ContainingType is not { } type) return [symbol];
        var implemented = type.AllInterfaces.SelectMany(one => one.GetMembers())
            .Where(one => SymbolEqualityComparer.Default.Equals(type.FindImplementationForInterfaceMember(one), symbol)).ToList();
        return implemented.Count > 0 ? implemented.SelectMany(Origins) : [symbol];
    }

    static bool Same(ISymbol one, ISymbol other) =>
        SymbolEqualityComparer.Default.Equals(one, other) || one.Locations.Any(at => at.IsInSource && other.Locations.Contains(at));

    /// <summary>The names in the document that stand for the same as this one. Not by <c>SymbolFinder</c>'s own
    /// search, which takes seconds for a <c>ToString</c>: it goes through all types of .NET.</summary>
    static async Task<List<SyntaxToken>> Places(SemanticModel model, SyntaxToken name, ISymbol symbol)
    {
        if (IsVar(name, symbol)) return [];
        var origins = Origins(symbol).ToList();
        var places = new List<SyntaxToken>();
        foreach (var token in (await model.SyntaxTree.GetRootAsync()).DescendantTokens(descendIntoTrivia: true))
        {
            // An attribute can also go without the end of its name.
            if (token.ValueText != name.ValueText && token.ValueText + "Attribute" != name.ValueText && token.ValueText != name.ValueText + "Attribute") continue;
            if (await Meaning(model, token) is { } meant && Origins(meant).Any(one => origins.Any(other => Same(one, other)))) places.Add(token);
        }
        return places;
    }

    static bool Declares(SyntaxToken name, ISymbol symbol) => symbol.Locations.Any(at => at.SourceTree == name.SyntaxTree && at.SourceSpan == name.Span);

    /// <summary>The ranges at which the document declares the name at a place.</summary>
    public static async Task<string> Definition(string text, int line, int character)
    {
        var model = Compiler.Model(text);
        var source = await model.SyntaxTree.GetTextAsync();
        var (_, symbol) = await Named(model, Offset(source, line, character));
        return Ranges(source, symbol?.Locations.Where(at => at.SourceTree == model.SyntaxTree).Select(at => at.SourceSpan) ?? []);
    }

    /// <summary>The ranges at which the document has what the name at a place stands for.</summary>
    public static async Task<string> References(string text, int line, int character, bool declared)
    {
        var model = Compiler.Model(text);
        var source = await model.SyntaxTree.GetTextAsync();
        var (name, symbol) = await Named(model, Offset(source, line, character));
        if (symbol == null) return "[]";
        var spans = new List<TextSpan>();
        foreach (var place in await Places(model, name, symbol))
            if (declared || !Declares(place, (await Meaning(model, place))!)) spans.Add(place.Span);
        return Ranges(source, spans);
    }

    static string Ranges(SourceText source, IEnumerable<TextSpan> spans) =>
        Json.Edits(spans.Select(span => (Place(source, span.Start), Place(source, span.End), (string?)null)));

    /// <summary>Whether the document alone declares what a name goes back to, and by its name: an <c>args</c> or a
    /// <c>value</c> stands nowhere else.</summary>
    static bool IsOwn(SyntaxToken name, ISymbol symbol) => !IsVar(name, symbol) && Origins(symbol).All(one => !one.Locations.IsEmpty &&
        one.Locations.All(at => at.SourceTree?.FilePath == Compiler.FileName && at.SourceTree.GetRoot().FindToken(at.SourceSpan.Start).ValueText == one.Name));

    /// <summary>The range of the name at a place, or none where it cannot be renamed.</summary>
    public static async Task<string> PrepareRename(string text, int line, int character)
    {
        var model = Compiler.Model(text);
        var source = await model.SyntaxTree.GetTextAsync();
        var (name, symbol) = await Named(model, Offset(source, line, character));
        return Ranges(source, symbol != null && IsOwn(name, symbol) ? [name.Span] : []);
    }

    /// <summary>LSP's edits that give the name at a place another one, or a word for why there are none
    /// (../../_dotnet/lsp.ts). Roslyn solves most clashes itself (<c>this.name</c>), but not all, so the program it
    /// makes is checked.</summary>
    public static async Task<string> Rename(string text, int line, int character, string to)
    {
        var document = Open(text);
        var model = (await document.GetSemanticModelAsync())!;
        var source = await document.GetTextAsync();
        var (name, symbol) = await Named(model, Offset(source, line, character));
        if (symbol == null || !IsOwn(name, symbol)) return "\"library\"";
        string plain = to.StartsWith('@') ? to[1..] : to;
        if (!SyntaxFacts.IsValidIdentifier(plain) || (plain == to && SyntaxFacts.GetKeywordKind(to) != SyntaxKind.None)) return "\"identifier\"";

        var solution = await Renamer.RenameSymbolAsync(document.Project.Solution, symbol, new SymbolRenameOptions(), plain);
        var renamed = solution.GetDocument(document.Id)!;
        var changes = (await renamed.GetTextChangesAsync(document)).ToList();
        // Where the name ends now: what stands before it can have changed too.
        int end = name.Span.End + changes.Where(one => one.Span.End <= name.Span.End).Sum(one => one.NewText!.Length - one.Span.Length);
        var after = (await renamed.GetSemanticModelAsync())!;
        var (now, meant) = await Named(after, end);
        bool isKept = meant != null && Errors(after) <= Errors(model) && (await Places(after, now, meant)).Count == (await Places(model, name, symbol)).Count;
        return isKept ? Changes(source, changes) : "\"clash\"";
    }

    static int Errors(SemanticModel model) => model.GetDiagnostics().Count(one => one.Severity == DiagnosticSeverity.Error);

    static string Changes(SourceText source, IEnumerable<TextChange> changes) =>
        Json.Edits(changes.Select(change => (Place(source, change.Span.Start), Place(source, change.Span.End), change.NewText)));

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
        bool hasTypes = list.ItemsList.Any(item => Json.IsType(Kind(item.Tags)));
        return Json.Completion(hasTypes, json =>
        {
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
        return Changes(source, await formatted.GetTextChangesAsync(document));
    }
}
