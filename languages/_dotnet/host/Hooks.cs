namespace Playground;

/// <summary>The body of a method of .NET's library is replaced by a call of the method that has this
/// attribute, which has the same parameters (an instance method's object comes first), or the first of
/// them.</summary>
[AttributeUsage(AttributeTargets.Method)]
sealed class ReplaceAttribute(string assembly, string type, string method) : Attribute
{
    public string Assembly => assembly;
    public string Type => type;
    public string Method => method;
}

/// <summary>A method of .NET's library calls the method that has this attribute before all else, and
/// goes on with what it returns in the place of its own parameter <c>result</c>.</summary>
[AttributeUsage(AttributeTargets.Method, AllowMultiple = true)]
sealed class BeforeAttribute(string assembly, string type, string method, string result = "") : Attribute
{
    public string Assembly => assembly;
    public string Type => type;
    public string Method => method;
    public string Result => result;
}

/// <summary>The resources of an assembly of .NET's library whose names end so are left out.</summary>
[AttributeUsage(AttributeTargets.Method, AllowMultiple = true)]
sealed class WithoutAttribute(string assembly, string ending) : Attribute
{
    public string Assembly => assembly;
    public string Ending => ending;
}

/// <summary>As <see cref="BeforeAttribute"/>, for a method that the runtime itself needs before it can
/// load this assembly: it calls what is in a new field of <c>Monitor</c>, named after the method with
/// this attribute, once that is set (<c>Waits.Begin</c>). If the call returns false, the
/// library's method returns at once, with nothing.</summary>
[AttributeUsage(AttributeTargets.Method, AllowMultiple = true)]
sealed class ToldAttribute(string assembly, string type, string method) : Attribute;

/// <summary>The method, which is the runtime's own code, calls its overload that also takes a
/// <c>ref bool</c>, which can be told.</summary>
[AttributeUsage(AttributeTargets.Method)]
sealed class ThroughAttribute(string assembly, string type, string method) : Attribute;
