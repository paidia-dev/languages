using System.Reflection.Metadata;
using System.Text.RegularExpressions;
using ICSharpCode.Decompiler;
using ICSharpCode.Decompiler.DebugInfo;
using ICSharpCode.Decompiler.Disassembler;
using ICSharpCode.Decompiler.Metadata;

namespace Playground;

/// <summary>The program's instructions for .NET's virtual machine, listed by ILSpy's library.</summary>
static partial class Il
{
    /// <summary><c>{ ok, text, mappings }</c>: <c>mappings</c> links the instructions to the pieces of the
    /// document they come from, in the protocol's shape. The symbols count the lines of the document from
    /// line <paramref name="firstLine"/>, and those of its part before from <see cref="Symbols.Hidden"/>.</summary>
    public static string Listing(byte[] program, byte[] programSymbols, int firstLine)
    {
        using var image = new PEFile("Program.dll", new MemoryStream(program));
        using var symbols = MetadataReaderProvider.FromPortablePdbStream(new MemoryStream(programSymbols));
        var output = new PlainTextOutput();
        var disassembler = new ReflectionDisassembler(output, CancellationToken.None)
        {
            DebugInfo = new Lines(symbols.GetMetadataReader()),
            ShowSequencePoints = true,
            DetectControlStructure = false,
        };
        disassembler.WriteModuleContents(image);
        var lines = new List<string>();
        var from = new List<(int Line, Match Point)>();
        Match? point = null;
        foreach (string line in output.ToString().Replace("\r", "").TrimEnd().Split('\n'))
        {
            // The disassembler names the source in a comment before the first instruction that comes from it.
            if (line.TrimStart().StartsWith("// sequence point:")) { point = Place().Match(line); continue; }
            if (!line.TrimStart().StartsWith("IL_")) point = null;
            else if (point is { Success: true }) from.Add((lines.Count, point));
            lines.Add(line);
        }
        return Json.Write(json =>
        {
            json.WriteStartObject();
            json.WriteBoolean("ok", true);
            json.WriteString("text", string.Join('\n', lines) + "\n");
            json.WriteStartArray("mappings");
            foreach (var (line, place) in from)
            {
                int Number(int group) => int.Parse(place.Groups[group].Value) - 1;
                int before = Number(1) >= Symbols.Hidden ? -Symbols.Hidden : Math.Max(firstLine, 0);
                json.WriteStartObject();
                json.Range("from", (line, lines[line].TakeWhile(char.IsWhiteSpace).Count()), (line, lines[line].Length));
                json.Range("to", (Number(1) + before, Number(2)), (Number(3) + before, Number(4)));
                json.WriteEndObject();
            }
            json.WriteEndArray();
            json.WriteEndObject();
        });
    }

    [GeneratedRegex(@"\(line (\d+), col (\d+)\) to \(line (\d+), col (\d+)\) in ")]
    private static partial Regex Place();

    /// <summary>The sequence points of the symbols: which instruction begins which piece of the source.</summary>
    sealed class Lines(MetadataReader symbols) : IDebugInfoProvider
    {
        public string Description => "";
        public string SourceFileName => "";

        public IList<ICSharpCode.Decompiler.DebugInfo.SequencePoint> GetSequencePoints(MethodDefinitionHandle method) =>
            [.. symbols.GetMethodDebugInformation(method).GetSequencePoints().Select(point => new ICSharpCode.Decompiler.DebugInfo.SequencePoint
            {
                Offset = point.Offset,
                StartLine = point.StartLine,
                StartColumn = point.StartColumn,
                EndLine = point.EndLine,
                EndColumn = point.EndColumn,
                DocumentUrl = symbols.GetString(symbols.GetDocument(point.Document).Name),
            })];

        public IList<Variable> GetVariables(MethodDefinitionHandle method)
        {
            var found = new List<Variable>();
            foreach (var handle in symbols.GetLocalScopes(method.ToDebugInformationHandle()))
                foreach (var local in symbols.GetLocalScope(handle).GetLocalVariables())
                {
                    var variable = symbols.GetLocalVariable(local);
                    found.Add(new Variable(variable.Index, symbols.GetString(variable.Name)));
                }
            return found;
        }

        public bool TryGetName(MethodDefinitionHandle method, int index, out string name)
        {
            name = GetVariables(method).FirstOrDefault(variable => variable.Index == index).Name ?? "";
            return name != "";
        }

        public bool TryGetExtraTypeInfo(MethodDefinitionHandle method, int index, out PdbExtraTypeInfo info)
        {
            info = default;
            return false;
        }
    }
}
