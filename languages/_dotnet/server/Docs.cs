using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace Playground;

/// <summary>The documentation of .NET's library, which the worker holds as text (../docs.ts).</summary>
static partial class Docs
{
    /// <summary>The XML of a member, by its id; empty if there is none.</summary>
    [JSImport("documentation", "playground")]
    public static partial string Find(string id);

    /// <summary>The summary and what is returned, as Markdown: of the id of a member, or of the XML of a
    /// comment in the document.</summary>
    public static string Markdown(string idOrXml)
    {
        if (idOrXml == "") return "";
        string xml = idOrXml.TrimStart().StartsWith('<') ? idOrXml : Find(idOrXml);
        if (xml == "") return "";
        XElement all;
        try { all = XElement.Parse($"<all>{xml}</all>"); }
        catch (XmlException) { return ""; }
        var said = new List<string>();
        if (all.Descendants("summary").FirstOrDefault() is { } summary) said.Add(Text(summary));
        else if (all.Elements().All(e => e.Name != "param" && e.Name != "returns")) said.Add(Text(all));
        if (all.Descendants("returns").FirstOrDefault() is { } returns) said.Add($"Returns: {Text(returns)}");
        return string.Join("\n\n", said.Where(text => text != ""));
    }

    static string Text(XElement element)
    {
        var said = new StringBuilder();
        foreach (var node in element.Nodes())
            if (node is XText words) said.Append(Plain(words.Value));
            else if (node is XElement inner)
            {
                string name = inner.Name.LocalName;
                string named = inner.Attributes().FirstOrDefault()?.Value.Split(':')[^1].Split('(')[0].Split('.')[^1] ?? "";
                if (name is "c" or "code") said.Append($"`{inner.Value.Trim()}`");
                else if (inner.IsEmpty && named != "") said.Append($"`{named}`");
                else said.Append(Text(inner)).Append(name == "para" ? "\n\n" : "");
            }
        return string.Join("\n\n", said.ToString().Split("\n\n").Select(part => string.Join(' ', part.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)))).Trim();
    }

    /// <summary>Text as Markdown that shows it as it is.</summary>
    public static string Plain(string text)
    {
        var plain = new StringBuilder();
        foreach (char c in text)
        {
            if ("\\`*_{}[]<>#|~".Contains(c)) plain.Append('\\');
            plain.Append(c);
        }
        return plain.ToString();
    }
}
