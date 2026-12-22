using Mono.Cecil;

// Checks the assemblies a site adds to a playground (modules/languages/_dotnet/package.nix):
//
//   Check <library-dir> <assembly>...
//
// Each has to find every type and member it names, in .NET's library for the browser or in the others.
// It fails with what is missing: a program would else end at the first use of it.

string library = args[0];
var paths = args[1..];
var resolver = new DefaultAssemblyResolver();
resolver.AddSearchDirectory(library);
foreach (string folder in paths.Select(path => Path.GetDirectoryName(Path.GetFullPath(path))!).Distinct()) resolver.AddSearchDirectory(folder);
var missing = new List<string>();
foreach (string path in paths)
{
    string name = Path.GetFileNameWithoutExtension(path);
    ModuleDefinition module;
    try { module = ModuleDefinition.ReadModule(path, new ReaderParameters { AssemblyResolver = resolver }); }
    catch (BadImageFormatException) { missing.Add($"{name} is not a .NET assembly"); continue; }
    // The runtime uses the IL of an assembly that has machine code beside it (ReadyToRun, 4).
    if ((module.Attributes & (ModuleAttributes.ILOnly | (ModuleAttributes)4)) == 0) { missing.Add($"{name} holds machine code, which a browser cannot run"); continue; }
    var absent = new HashSet<string>();
    foreach (var reference in module.AssemblyReferences)
        try { resolver.Resolve(reference); }
        catch (AssemblyResolutionException) { absent.Add(reference.Name); missing.Add($"{name} needs the assembly {reference.Name}, which is not there"); }
    bool Known(TypeReference type) => type.GetElementType().Scope is not AssemblyNameReference scope || !absent.Contains(scope.Name);
    foreach (var type in module.GetTypeReferences())
        if (Known(type) && type.Resolve() == null) missing.Add($"{name} needs {type.FullName}, which is not there");
    foreach (var member in module.GetMemberReferences())
        if (member.DeclaringType is { } owner and not ArrayType && Known(owner) && owner.Resolve() != null && member switch
        {
            MethodReference method => method.Resolve() == null,
            FieldReference field => field.Resolve() == null,
            _ => false,
        })
            missing.Add($"{name} needs {member.FullName}, which is not there");
}
foreach (string text in missing.Take(20)) Console.Error.WriteLine($"error: {text}");
return missing.Count == 0 ? 0 : 1;
