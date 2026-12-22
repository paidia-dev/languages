using System.Text;

namespace Playground;

/// <summary>
/// The console of a program whose input and output are files, as on Linux, but its colours are kept.
/// .NET's browser library has no input, and throws at most of the rest of <see cref="Console"/>.
/// </summary>
[System.Diagnostics.StackTraceHidden]
public static class Terminal
{
    const string Assembly = "System.Console";
    const string Pal = "System.ConsolePal";
    const ConsoleColor None = (ConsoleColor)(-1);

    /// <summary>The reader's input text, in UTF-8.</summary>
    internal static byte[] Input = [];
    static int position;

    static readonly Stream output = Console.OpenStandardOutput();
    static readonly Stream error = Console.OpenStandardError();
    static ConsoleColor foreground = None;
    static ConsoleColor background = None;

    /// <summary>Writes on standard error, wherever the program has turned <c>Console.Error</c>.</summary>
    internal static void Error(string text) => Error(Encoding.UTF8.GetBytes(text));
    internal static void Error(byte[] text) => error.Write(text);

    /// <summary>Standard input: every stream a program opens on it reads on where the last stopped.</summary>
    sealed class InputStream : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override int Read(byte[] buffer, int offset, int count)
        {
            ValidateBufferArguments(buffer, offset, count);
            return Read(buffer.AsSpan(offset, count));
        }
        public override int Read(Span<byte> buffer)
        {
            int count = Math.Min(buffer.Length, Input.Length - position);
            Input.AsSpan(position, count).CopyTo(buffer);
            position += count;
            return count;
        }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    [Replace(Assembly, Pal, "OpenStandardInput")]
    public static Stream OpenStandardInput() => new InputStream();

    [Replace(Assembly, Pal, "GetOrCreateReader")]
    public static TextReader Reader() => TextReader.Synchronized(new StreamReader(new InputStream()));

    [Replace(Assembly, Pal, "get_InputEncoding")]
    public static Encoding InputEncoding() => Encoding.Default;

    [Replace(Assembly, Pal, "SetConsoleInputEncoding")]
    public static void SetInputEncoding(Encoding encoding) { }

    [Replace(Assembly, "System.Console", "get_IsInputRedirected")]
    public static bool InputIsFile() => true;

    [Replace(Assembly, "System.Console", "get_IsOutputRedirected")]
    public static bool OutputIsFile() => true;

    [Replace(Assembly, "System.Console", "get_IsErrorRedirected")]
    public static bool ErrorIsFile() => true;

    [Replace(Assembly, Pal, "ReadKey")]
    public static ConsoleKeyInfo ReadKey(bool intercept) => throw new InvalidOperationException(
        "Cannot read keys when either application does not have a console or when console input has been redirected. Try Console.Read.");

    [Replace(Assembly, Pal, "get_TreatControlCAsInput")]
    public static bool ControlC() => false;

    [Replace(Assembly, Pal, "set_TreatControlCAsInput")]
    public static void SetControlC(bool value) { }

    // --- What a file has none of ----------------------------------------------------------------

    [Replace(Assembly, Pal, "Clear")]
    public static void Clear() { }

    [Replace(Assembly, Pal, "Beep")]
    public static void Beep() { }

    [Replace(Assembly, Pal, "set_Title")]
    public static void SetTitle(string value) { }

    [Replace(Assembly, Pal, "set_CursorVisible")]
    public static void SetCursorVisible(bool value) { }

    [Replace(Assembly, Pal, "get_CursorSize")]
    public static int CursorSize() => 100;

    [Replace(Assembly, Pal, "SetCursorPosition")]
    public static void SetCursorPosition(int left, int top) { }

    [Replace(Assembly, Pal, "GetCursorPosition")]
    public static (int Left, int Top) CursorPosition() => (0, 0);

    [Replace(Assembly, Pal, "get_BufferWidth")]
    public static int BufferWidth() => 80;

    [Replace(Assembly, Pal, "get_BufferHeight")]
    public static int BufferHeight() => 24;

    [Replace(Assembly, Pal, "get_WindowWidth")]
    public static int WindowWidth() => 80;

    [Replace(Assembly, Pal, "get_WindowHeight")]
    public static int WindowHeight() => 24;

    [Replace(Assembly, Pal, "get_LargestWindowWidth")]
    public static int LargestWindowWidth() => 80;

    [Replace(Assembly, Pal, "get_LargestWindowHeight")]
    public static int LargestWindowHeight() => 24;

    // --- Colours --------------------------------------------------------------------------------

    [Replace(Assembly, Pal, "get_ForegroundColor")]
    public static ConsoleColor Foreground() => foreground;

    [Replace(Assembly, Pal, "set_ForegroundColor")]
    public static void SetForeground(ConsoleColor value) => Set(ref foreground, value);

    [Replace(Assembly, Pal, "get_BackgroundColor")]
    public static ConsoleColor Background() => background;

    [Replace(Assembly, Pal, "set_BackgroundColor")]
    public static void SetBackground(ConsoleColor value) => Set(ref background, value);

    [Replace(Assembly, Pal, "ResetColor")]
    public static void ResetColor()
    {
        foreground = background = None;
        Colour("0");
    }

    static void Set(ref ConsoleColor which, ConsoleColor value)
    {
        if (value != None && !Enum.IsDefined(value))
            throw new ArgumentException("The ConsoleColor enum value was not defined on that enum. Please use a defined color from the enum.");
        which = value;
        Colour("0");
        if (foreground != None) Colour($"{Code(foreground, 30)}");
        if (background != None) Colour($"{Code(background, 40)}");
    }

    /// <summary>ConsoleColor counts blue, green, red; a terminal counts red, green, blue.</summary>
    static int Code(ConsoleColor colour, int normal)
    {
        int n = (int)colour;
        int turned = ((n & 1) << 2) | (n & 2) | ((n & 4) >> 2);
        return (n < 8 ? normal : normal + 60) + turned;
    }

    static void Colour(string code) => output.Write(Encoding.ASCII.GetBytes($"\e[{code}m"));
}
