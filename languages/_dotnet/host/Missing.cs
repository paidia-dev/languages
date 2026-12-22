using System.Net.Http;

namespace Playground;

/// <summary>What a page's .NET does not have, and does not name itself. The frame a program runs in has
/// no network; the browser's refusal of a request would come as a promise, which cannot settle while the
/// program holds the worker's one thread, so it is refused here at once.</summary>
[System.Diagnostics.StackTraceHidden]
public static class Missing
{
    const string None = "There is no network here: a page's program cannot ask another host.";

    [Replace("System.Net.Sockets", "System.SR", "get_SystemNetSockets_PlatformNotSupported")]
    public static string Sockets() => None;

    [Before("System.Security.Cryptography", "System.Security.Cryptography.Aes", "Create")]
    [Before("System.Security.Cryptography", "System.Security.Cryptography.RSA", "Create")]
    [Before("System.Security.Cryptography", "System.Security.Cryptography.ECDsa", "Create")]
    public static void Ciphers() => throw new PlatformNotSupportedException(
        "There are no ciphers or signatures here (AES, RSA, ECDSA): a page's .NET has the SHA hashes, their HMACs and random numbers.");

    [Replace("System.Net.Http", "System.Net.Http.BrowserHttpHandler", "SendAsync")]
    public static Task<HttpResponseMessage> Send(object handler, HttpRequestMessage request, CancellationToken cancelled) =>
        Task.FromException<HttpResponseMessage>(new HttpRequestException(HttpRequestError.ConnectionError, None));

    [Replace("System.Net.WebSockets.Client", "System.Net.WebSockets.BrowserWebSocket", "ConnectAsync")]
    public static Task Connect(object socket, Uri address, List<string> protocols, CancellationToken cancelled) =>
        Task.FromException(new System.Net.WebSockets.WebSocketException(None));
}
