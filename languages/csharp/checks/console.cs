// Standard input, output, the error stream, arguments, the environment and the exit code.
Console.Write("name? ");
string name = Console.ReadLine() ?? "nobody";
Console.WriteLine($"[{name}] {args.Length} {string.Join("|", args)}");
Console.WriteLine((char)Console.Read() + " " + Console.In.Peek());
Console.WriteLine(Console.In.ReadToEnd().ReplaceLineEndings("/"));
Console.WriteLine(Console.ReadLine() is null);
Console.Error.WriteLine("to the error stream");
Console.WriteLine("{0} and {1:F1} and {{}}", 1, 2.25);
Console.WriteLine(null as object);
Console.WriteLine(new char[] { 'a', 'b' });
Console.WriteLine($"{Console.IsInputRedirected} {Console.IsOutputRedirected} {Environment.NewLine.Length} {Environment.GetCommandLineArgs().Length} {Environment.GetEnvironmentVariable("NOTHING") is null}");
using (var writer = new StringWriter()) { var before = Console.Out; Console.SetOut(writer); Console.Write("caught"); Console.SetOut(before); Console.WriteLine(writer); }
Console.OutputEncoding = System.Text.Encoding.UTF8;
Console.WriteLine("ünïcödé 日本 👋");
Environment.ExitCode = 3;
AppDomain.CurrentDomain.ProcessExit += (_, _) => Console.WriteLine("last words");
