/** What to add to an error that says a playground lacks something: what it lacks, in plain words. */

const LACKS: [error: RegExp, words: string][] = [
  [
    /Isolate|ReceivePort|SendPort/,
    "A program here has one isolate: Isolate.run and Isolate.spawn need Dart on a computer.",
  ],
  [
    /Socket|InternetAddress|NetworkInterface|SecurityContext|X509Certificate|_IOCrypto/,
    "A program here has no network.",
  ],
  [/Process/, "A program here cannot start another, nor receive signals."],
  [/ZLib/, "Compression (gzip, zlib) needs Dart on a computer."],
  [/_Namespace|Directory|File|_IOService/, "This use of files needs Dart on a computer."],
  [/terminal/, "Standard input and output are not a terminal here."],
];

/** The words for an error as Dart prints it; none for one that is the program's own. */
export function hint(error: string): string | undefined {
  if (error === "Stack Overflow")
    return "A browser gives a program less stack than a computer does, and the program cannot catch this error here.";
  if (/^NoSuchMethodError: .*'(?:from|has)Environment'/.test(error))
    return "Here only a constant can ask for it: `const String.fromEnvironment(…)`.";
  const unsupported = /^(?:Unsupported operation|Std(?:in|out)Exception): (.*)/.exec(error)?.[1];
  if (unsupported === undefined) return undefined;
  return LACKS.find(([pattern]) => pattern.test(unsupported))?.[1];
}
