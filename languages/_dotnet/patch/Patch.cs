using Mono.Cecil;
using Mono.Cecil.Cil;

// Turns methods of .NET's browser library to those of ../host that name them (../host/Hooks.cs):
//
//   Patch <host.dll> <library-dir> <out-dir> [trimmed]
//
// writes the assemblies it changes to <out-dir>. A method that is not in the library, or has other
// parameters than the host's, fails the build: a new release then asks for a look at ../host. Of a
// library that is `trimmed` for one program, methods can be missing.

var (hostPath, library, output) = (args[0], args[1], args[2]);
bool trimmed = args.Length > 3 && args[3] == "trimmed";
var resolver = new DefaultAssemblyResolver();
resolver.AddSearchDirectory(library);
var reading = new ReaderParameters { AssemblyResolver = resolver, InMemory = true };
var host = ModuleDefinition.ReadModule(hostPath, reading);
var opened = new Dictionary<string, ModuleDefinition>();

foreach (var hook in host.Types.SelectMany(t => t.Methods))
    foreach (var attribute in hook.CustomAttributes.Where(a => a.AttributeType.Namespace == "Playground"))
    {
        var text = attribute.ConstructorArguments.Select(a => (string)a.Value).ToArray();
        if (trimmed && !File.Exists(Path.Combine(library, text[0] + ".dll"))) continue;
        var module = Open(text[0]);
        string kind = attribute.AttributeType.Name;
        if (kind == "WithoutAttribute") Without(module, text[1]);
        else if (kind is "ToldAttribute" or "ThroughAttribute" && trimmed) continue; // For a program that calls Host.Run.
        else if (kind == "ThroughAttribute") Through(module.GetType(text[1]), text[2]);
        else if (Find(module, text[1], text[2], hook) is { } method)
        {
            if (kind == "ReplaceAttribute") Replace(method, hook);
            else if (kind == "ToldAttribute") Tell(method, hook);
            else Before(method, hook, text[3]);
        }
    }

Directory.CreateDirectory(output);
foreach (var (name, module) in opened) module.Write(Path.Combine(output, name + ".dll"));

ModuleDefinition Open(string name) => opened.TryGetValue(name, out var module)
    ? module
    : opened[name] = ModuleDefinition.ReadModule(Path.Combine(library, name + ".dll"), reading);

MethodDefinition? Find(ModuleDefinition module, string type, string name, MethodDefinition hook) =>
    module.GetType(type) is { } found ? Only(found, name, method => Takes(method, hook))
    : trimmed ? null : throw new Exception($"{module.Name} has no type {type}");

MethodDefinition? Only(TypeDefinition type, string name, Func<MethodDefinition, bool> fits)
{
    var found = type.Methods.Where(m => m.Name == name && fits(m)).ToArray();
    if (found.Length > 1) found = found.Where(m => m.Parameters.Count == found.Min(one => one.Parameters.Count)).ToArray();
    return found.Length == 1 ? found[0] : trimmed && found.Length == 0 ? null
        : throw new Exception($"{found.Length} methods {type.FullName}.{name} are as ../host has them");
}

static bool Takes(MethodDefinition method, MethodDefinition hook)
{
    var own = hook.Parameters.Select(p => p.ParameterType.FullName).ToList();
    if (method.HasThis)
    {
        if (own.Count == 0 || (own[0] != method.DeclaringType.FullName && own[0] != "System.Object")) return false;
        own.RemoveAt(0);
    }
    return own.SequenceEqual(method.Parameters.Take(own.Count).Select(p => p.ParameterType.FullName));
}

static void Replace(MethodDefinition method, MethodDefinition hook)
{
    if (method.ReturnType.FullName != hook.ReturnType.FullName) throw new Exception($"{method.FullName} returns another type");
    method.ImplAttributes &= ~(MethodImplAttributes.InternalCall | MethodImplAttributes.CodeTypeMask);
    method.Body = new MethodBody(method);
    var code = method.Body.GetILProcessor();
    foreach (var load in Arguments(code, method, hook)) code.Append(load);
    code.Emit(OpCodes.Call, Import(method.Module, hook));
    code.Emit(OpCodes.Ret);
}

static void Before(MethodDefinition method, MethodDefinition hook, string result)
{
    var code = method.Body.GetILProcessor();
    var first = method.Body.Instructions[0];
    foreach (var load in Arguments(code, method, hook)) code.InsertBefore(first, load);
    code.InsertBefore(first, code.Create(OpCodes.Call, Import(method.Module, hook)));
    if (result == "") return;
    var parameter = method.Parameters.Single(p => p.Name == result);
    if (parameter.ParameterType.FullName != hook.ReturnType.FullName) throw new Exception($"{method.FullName}: {result} has another type");
    code.InsertBefore(first, code.Create(OpCodes.Starg, parameter));
}

static void Tell(MethodDefinition method, MethodDefinition hook)
{
    var module = method.Module;
    bool asks = hook.ReturnType.FullName == "System.Boolean";
    var generic = module.GetType(asks ? $"System.Func`{hook.Parameters.Count + 1}" : $"System.Action`{hook.Parameters.Count}");
    var type = new GenericInstanceType(generic);
    foreach (var parameter in hook.Parameters) type.GenericArguments.Add(module.GetType(parameter.ParameterType.FullName));
    if (asks) type.GenericArguments.Add(module.TypeSystem.Boolean);
    var holder = module.GetType("System.Threading.Monitor");
    var told = holder.Fields.FirstOrDefault(f => f.Name == hook.Name);
    if (told == null) holder.Fields.Add(told = new FieldDefinition(hook.Name, FieldAttributes.Public | FieldAttributes.Static, type));
    var made = generic.Methods.Single(m => m.Name == "Invoke");
    var invoke = new MethodReference("Invoke", made.ReturnType, type) { HasThis = true };
    foreach (var parameter in made.Parameters) invoke.Parameters.Add(new ParameterDefinition(parameter.ParameterType));

    var code = method.Body.GetILProcessor();
    var first = method.Body.Instructions[0];
    void Add(Instruction one) => code.InsertBefore(first, one);
    Add(code.Create(OpCodes.Ldsfld, told));
    Add(code.Create(OpCodes.Brfalse, first));
    Add(code.Create(OpCodes.Ldsfld, told));
    foreach (var load in Arguments(code, method, hook)) Add(load);
    Add(code.Create(OpCodes.Callvirt, invoke));
    if (!asks) return;
    Add(code.Create(OpCodes.Brtrue, first));
    if (method.ReturnType.FullName != "System.Void") Add(code.Create(OpCodes.Ldc_I4_0));
    Add(code.Create(OpCodes.Ret));
}

void Through(TypeDefinition type, string name)
{
    var one = Only(type, name, m => m.Parameters.Count == 1);
    var other = Only(type, name, m => m.Parameters.Count == 2 && m.Parameters[1].ParameterType.IsByReference);
    if (one == null || other == null) return;
    one.ImplAttributes &= ~(MethodImplAttributes.InternalCall | MethodImplAttributes.CodeTypeMask);
    one.Body = new MethodBody(one) { InitLocals = true };
    var taken = new VariableDefinition(type.Module.TypeSystem.Boolean);
    one.Body.Variables.Add(taken);
    var code = one.Body.GetILProcessor();
    code.Emit(OpCodes.Ldarg_0);
    code.Emit(OpCodes.Ldloca, taken);
    code.Emit(OpCodes.Call, other);
    code.Emit(OpCodes.Ret);
}

/// The method's own arguments, as many as the host's method takes.
static IEnumerable<Instruction> Arguments(ILProcessor code, MethodDefinition method, MethodDefinition hook)
{
    int own = method.HasThis ? 1 : 0;
    if (method.HasThis) yield return code.Create(OpCodes.Ldarg_0);
    foreach (var parameter in method.Parameters.Take(hook.Parameters.Count - own)) yield return code.Create(OpCodes.Ldarg, parameter);
}

void Without(ModuleDefinition module, string ending)
{
    var gone = module.Resources.Where(r => r.Name.EndsWith(ending)).ToArray();
    if (gone.Length == 0 && !trimmed) throw new Exception($"{module.Name} has no resource *{ending}");
    foreach (var resource in gone) module.Resources.Remove(resource);
}

/// The host's method as the library's module names it. Its types are the module's own where it has
/// them: .NET's core library cannot look for itself behind the names of the reference assemblies.
static MethodReference Import(ModuleDefinition module, MethodDefinition hook)
{
    TypeReference Own(TypeReference type) => type switch
    {
        ByReferenceType reference => new ByReferenceType(Own(reference.ElementType)),
        ArrayType array => new ArrayType(Own(array.ElementType)),
        GenericInstanceType generic => Instance(generic),
        _ => module.GetType(type.FullName) ?? module.ImportReference(type),
    };
    TypeReference Instance(GenericInstanceType generic)
    {
        var made = new GenericInstanceType(Own(generic.ElementType));
        foreach (var argument in generic.GenericArguments) made.GenericArguments.Add(Own(argument));
        return made;
    }
    var method = new MethodReference(hook.Name, Own(hook.ReturnType), module.ImportReference(hook.DeclaringType));
    foreach (var parameter in hook.Parameters) method.Parameters.Add(new ParameterDefinition(Own(parameter.ParameterType)));
    return method;
}
