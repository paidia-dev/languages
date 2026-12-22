namespace Playground;

/// <summary>The DTDs of XHTML 1.0 and RSS 0.91 that .NET carries for <c>XmlPreloadedResolver</c> are
/// not in the package: their texts have terms of their own (ISO 8879's entity sets, Netscape's).</summary>
public static class Dtds
{
    [Replace("System.Private.Xml", "System.Xml.Resolvers.XmlPreloadedResolver/XmlKnownDtdData", "AsStream")]
    [Without("System.Private.Xml", ".dtd")]
    [Without("System.Private.Xml", ".ent")]
    public static Stream Missing(object data) => throw new PlatformNotSupportedException(
        "The .NET in this page does not carry the DTDs of XHTML 1.0 and RSS 0.91.");
}
