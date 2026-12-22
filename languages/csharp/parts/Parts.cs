using Mono.Cecil;

// Lists the parts of Roslyn's services for editors that the trimmer has kept whole (../trim.xml), as
// `<assembly> <type>` lines:
//
//   Parts <assembly>...
//
// Roslyn itself finds them by reading the attributes of every type, which takes the browser seconds, and
// stumbles over parts that lack their constructor.

// What needs a whole editor: snippets with stops, analyzers, languages inside strings, the directives of
// a program that is a file beside others.
string[] without = ["Snippet", "ImportCompletion", "DiagnosticAnalyzerQuickInfo", "AppDirective", "EmbeddedLanguage"];

var folder = new DefaultAssemblyResolver();
folder.AddSearchDirectory(Path.GetDirectoryName(Path.GetFullPath(args[0])));

foreach (string path in args)
{
    var module = ModuleDefinition.ReadModule(path, new ReaderParameters { AssemblyResolver = folder });
    foreach (var type in module.GetTypes())
        if (!type.IsAbstract && !without.Any(type.Name.Contains) && !type.HasGenericParameters && Exported(type) && type.Methods.Any(m => m.IsConstructor && !m.IsStatic))
            Console.WriteLine($"{module.Assembly.Name.Name} {type.FullName.Replace('/', '+')}");
}

static bool Exported(TypeDefinition type) =>
    type.CustomAttributes.Concat(type.Properties.SelectMany(p => p.CustomAttributes)).Any(attribute =>
    {
        for (var of = attribute.AttributeType.Resolve(); of != null; of = of.BaseType?.Resolve())
            if (of.FullName == "System.Composition.ExportAttribute") return true;
        return false;
    });
