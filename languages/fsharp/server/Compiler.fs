/// The F# compiler as the package's workers use it: the compiler's own service for editors (FCS), which
/// checks and compiles a document as `dotnet run` compiles the one file of a new console project (the
/// newest F#, a debug build). Lines are counted from 0, as LSP does; the service counts from 1.
module Playground.Compiler

open System
open System.IO
open FSharp.Compiler.CodeAnalysis
open FSharp.Compiler.Diagnostics
open FSharp.Compiler.EditorServices
open FSharp.Compiler.IO
open FSharp.Compiler.Symbols
open FSharp.Compiler.Text
open FSharp.Compiler.Tokenization

/// What traces and messages name the document.
[<Literal>]
let FileName = "Program.fs"

// Not in the root: there the compiler takes a file's name for an option.
let private file = "/program/" + FileName
let private image = "/program/Program.dll"
let private symbols = "/program/Program.pdb"

type Place =
    { StartLine: int; Start: int; EndLine: int; End: int }

type Found =
    { At: Place; Severity: int; Code: string; Message: string }

/// The name that is linked, what the compiler says of it, and where its documentation is.
type Entry = { Signature: string; Documentation: string }

type Item =
    { Label: string; Insert: string; Kind: int }

type Overload =
    { Label: string; Parameters: string[]; Documentation: string }

type Call =
    { Overloads: Overload[]; Active: int; Argument: int }

let private references = ResizeArray<string>()

/// Adds an assembly programs can use.
let reference (name: string) (bytes: byte[]) =
    Directory.CreateDirectory "/references" |> ignore
    let path = "/references/" + name
    File.WriteAllBytes(path, bytes)
    references.Add path

let private arguments =
    lazy
        [| "--noframework"
           "--targetprofile:netcore"
           "--simpleresolution"
           "--langversion:latest"
           "--nologo"
           "--debug:portable"
           "--optimize-"
           // Not as `dotnet run`, whose stack is larger: here calls that end a function would fill it.
           "--tailcalls+"
           "--warn:3"
           "--warnaserror:3239"
           "--fullpaths"
           "--nowin32manifest"
           // The page's one thread; the compiler warns (75) that this option is for its own tests.
           "--parallelcompilation-"
           "--nowarn:75"
           "--define:DEBUG"
           "--define:TRACE"
           "--define:NET"
           "--define:NETCOREAPP"
           for version in 5..11 do
               $"--define:NET{version}_0_OR_GREATER"
           "--define:NET11_0"
           "--out:" + image
           for path in references do
               "--reference:" + path |]

let private checker =
    lazy (FSharpChecker.Create(projectCacheSize = 1, keepAssemblyContents = false, parallelReferenceResolution = false, suggestNamesForErrors = true))

let private options =
    lazy
        { checker.Value.GetProjectOptionsFromCommandLineArgs("/program/Program.fsproj", arguments.Value) with
            SourceFiles = [| file |] }

let private place (range: range) =
    { StartLine = range.StartLine - 1
      Start = range.StartColumn
      EndLine = range.EndLine - 1
      End = range.EndColumn }

/// On a program that is nested too deeply the service goes on in a thread with a stack of its own; a page
/// has none, and it says so of the program.
let private said (diagnostic: FSharpDiagnostic) =
    if diagnostic.Message.Contains "new Thread(...).Start()" then
        "This program is nested too deeply for the compiler, which has 1 MB of stack in a page."
    elif diagnostic.ErrorNumber = 76 then
        "A playground compiles a program, not a script: it has no `#r`, `#load` or `#I`."
    else
        diagnostic.Message

let private found (move: Place -> Place) (diagnostics: FSharpDiagnostic[]) =
    diagnostics
    |> Array.filter (fun d -> d.Severity <> FSharpDiagnosticSeverity.Hidden)
    |> Array.map (fun d ->
        { At = move (place d.Range)
          Severity =
            match d.Severity with
            | FSharpDiagnosticSeverity.Error -> 1
            | FSharpDiagnosticSeverity.Warning -> 2
            | _ -> 3
          Code = d.ErrorNumberText
          Message = said d })
    // Checking and compiling can each report a warning.
    |> Array.distinct

/// The last document that was checked, which most requests ask about again.
let mutable private last: (string * (FSharpParseFileResults * FSharpCheckFileResults option)) option = None

let private check (text: string) =
    async {
        match last with
        | Some(before, answer) when before = text -> return answer
        | _ ->
            let! parsed, answer =
                checker.Value.ParseAndCheckFileInProject(file, hash text, SourceText.ofString text, options.Value)

            let answer =
                parsed,
                match answer with
                | FSharpCheckFileAnswer.Succeeded results -> Some results
                | FSharpCheckFileAnswer.Aborted -> None

            last <- Some(text, answer)
            return answer
    }

let private start work = Async.StartAsTask work

let diagnose text =
    start (
        async {
            match! check text with
            | parsed, None -> return found id parsed.Diagnostics
            | parsed, Some results -> return found id (Array.append parsed.Diagnostics results.Diagnostics)
        }
    )

/// The number in `_dotnet/host/Symbols.cs` that the lines of a hidden part come after.
let private hidden = 1_000_000

/// The document with a line before its hidden part, and one after, that number each: the compiler
/// then counts the reader's lines from their first, in messages, traces and symbols.
let private named (text: string) firstLine =
    if firstLine <= 0 then
        text
    else
        let lines = text.Split '\n'
        let part lines = String.concat "\n" lines
        $"# {hidden + 1} \"{FileName}\"\n{part (Array.truncate firstLine lines)}\n# 1 \"{FileName}\"\n{part (Array.skip (min firstLine lines.Length) lines)}"

/// Compiles the document for a run: its diagnostics, and the program and its symbols if it has no error.
let compile (text: string) firstLine =
    start (
        async {
            Directory.CreateDirectory "/program" |> ignore
            File.WriteAllText(file, named text firstLine)
            for old in [ image; symbols ] do
                File.Delete old

            let! diagnostics, failure = checker.Value.Compile(Array.concat [ [| "fsc.exe" |]; arguments.Value; [| file |] ])

            let move at =
                let by = if at.StartLine >= hidden then -hidden else max firstLine 0
                { at with StartLine = at.StartLine + by; EndLine = at.EndLine + by }

            let diagnostics = found move diagnostics

            match failure with
            | Some error when not (Array.exists (fun d -> d.Severity = 1) diagnostics) -> return raise error
            | _ when File.Exists image -> return diagnostics, File.ReadAllBytes image, File.ReadAllBytes symbols
            | _ -> return diagnostics, [||], [||]
        }
    )

/// The types the compiler inferred: the document's signature, or nothing if it has errors.
let signature text =
    start (
        async {
            match! check text with
            | _, Some results when results.Diagnostics |> Array.forall (fun d -> d.Severity <> FSharpDiagnosticSeverity.Error) ->
                return
                    match results.GenerateSignature() with
                    | Some source -> source.GetSubTextString(0, source.Length).Trim() + "\n"
                    | None -> ""
            | _ -> return ""
        }
    )

let private lineOf (text: string) line =
    let lines = text.Split '\n'
    if line < lines.Length then lines[line].TrimEnd '\r' else ""

let private documentation =
    function
    | FSharpXmlDoc.FromXmlFile(_, id) -> id
    | FSharpXmlDoc.FromXmlText doc -> doc.GetXmlText()
    | FSharpXmlDoc.None -> ""

/// Asks what is known of the name at a place, with the arguments that the service's own functions take: the
/// line's number, the column behind the name, the line's text, and the parts of the name.
let private about (text: string) line character nothing (ask: FSharpCheckFileResults -> int * int * string * string list -> 'a) =
    async {
        let at = lineOf text line

        match! check text with
        | _, Some results ->
            match QuickParse.GetCompleteIdentifierIsland true at character with
            | Some(name, last, _) -> return ask results (line + 1, last, at, List.ofArray (name.Split '.'))
            | None -> return nothing
        | _ -> return nothing
    }

/// What the compiler says of the name at a place: its entries.
let hover text line character =
    about text line character [||] (fun results (line, last, at, names) ->
        let (ToolTipText elements) =
            results.GetToolTip(line, last, at, names, FSharpTokenTag.Identifier)

        [| for element in elements do
               match element with
               | ToolTipElement.Group group ->
                   for data in group do
                       let types =
                           data.TypeMapping |> List.map (fun mapping -> "\n" + mapping.Text) |> String.concat ""

                       { Signature = data.MainDescription.Text + types
                         Documentation = documentation data.XmlDoc }
               | _ -> () |])
    |> start

/// Where the document declares the name at a place.
let definition text line character =
    about text line character [||] (fun results (line, last, at, names) ->
        match results.GetDeclarationLocation(line, last, at, names) with
        | FindDeclResult.DeclFound range when range.FileName = file -> [| place range |]
        | _ -> [||])
    |> start

/// What tells a symbol from others: where it is declared, else its whole name. A constructor counts as its type.
let private identity (symbol: FSharpSymbol) =
    let symbol =
        match symbol with
        | :? FSharpMemberOrFunctionOrValue as it when it.IsConstructor && it.DeclaringEntity.IsSome ->
            it.DeclaringEntity.Value :> FSharpSymbol
        | _ -> symbol

    match symbol.ImplementationLocation with
    | Some at -> at.FileName, at.StartLine, at.StartColumn
    | None -> symbol.FullName, 0, 0

/// The name at a place, the names that stand for the same, those of them that declare it, and whether the document
/// alone declares it.
type private Same =
    { Here: Place
      Names: Set<Place>
      Declaring: Set<Place>
      Own: bool }

let private same text line character =
    about text line character None (fun results (_, last, _, island) ->
        // The mark of a type's parameter is no part of its name.
        let word = (List.last island).TrimStart('\'', '^')
        let lines = text.Split '\n'

        // The compiler's range for `area` is all of `Shapes.area`.
        let named =
            [| for one in results.GetAllUsesOfAllSymbolsInFile() do
                   let range = place one.Range
                   let at = { range with StartLine = range.EndLine; Start = range.End - word.Length }

                   if
                       at.Start >= 0
                       && at.EndLine < lines.Length
                       && String.CompareOrdinal(lines[at.EndLine], at.Start, word, 0, word.Length) = 0
                   then
                       let it = identity one.Symbol
                       let declares = one.IsFromDefinition || it = (file, one.Range.StartLine, one.Range.StartColumn)
                       at, it, declares |]

        // The name of an override stands for itself and for what it overrides, and so joins the two.
        let rec all known =
            let names = set [ for at, it, _ in named do if Set.contains it known then at ]
            let more = set [ for at, it, _ in named do if names.Contains at then it ]
            if more = known then names, known else all more

        let here = { StartLine = line; Start = last - word.Length; EndLine = line; End = last }
        let names, known = all (set [ for at, it, _ in named do if at = here then it ])

        if known.IsEmpty || word = "_" then
            None
        else
            Some
                { Here = here
                  Names = names
                  Declaring = names |> Set.intersect (set [ for at, _, declares in named do if declares then at ])
                  Own = known |> Set.forall (fun (path, _, _) -> path = file) })

/// Where the document has what the name at a place stands for.
let uses text line character declared =
    async {
        match! same text line character with
        | Some found -> return Set.toArray (if declared then found.Names else found.Names - found.Declaring)
        | None -> return [||]
    }
    |> start

/// The name at a place, if it can be renamed.
let renameable text line character =
    async {
        match! same text line character with
        | Some found when found.Own -> return [| found.Here |]
        | _ -> return [||]
    }
    |> start

/// How often the compiler finds the program wrong, or its lines out of line (58), which a longer name can do.
let private faults text =
    async {
        let! parsed, results = check text

        return
            results
            |> Option.fold (fun found results -> Array.append found results.Diagnostics) parsed.Diagnostics
            |> Array.filter (fun d -> d.Severity = FSharpDiagnosticSeverity.Error || d.ErrorNumber = 58)
            |> Array.length
    }

/// The places where the name at a place gets another one, or a word for why it does not (../../_dotnet/lsp.ts). The
/// compiler does not say whether a name is free, so it checks the program with the new one: each name must still
/// stand for the same.
let rename (text: string) line character (name: string) =
    async {
        match! same text line character with
        | Some found when found.Own ->
            if FSharpKeywords.NormalizeIdentifierBackticks name <> name then
                return [||], "identifier"
            else
                let! before = faults text
                let lines = text.Split '\n'
                let places = Set.toArray found.Names

                for at in Array.rev places do
                    lines[at.EndLine] <- lines[at.EndLine].Remove(at.Start, at.End - at.Start).Insert(at.Start, name)

                // A place moves with the names before it on its line.
                let moved (at: Place) =
                    let before = places |> Array.filter (fun one -> one.EndLine = at.EndLine && one.Start < at.Start)
                    let start = at.Start + (before |> Array.sumBy (fun one -> name.Length - (one.End - one.Start)))
                    { at with Start = start; End = start + name.Length }

                let text = String.concat "\n" lines
                let! after = faults text
                let! found = same text line (moved found.Here).Start
                let isKept = found |> Option.exists (fun now -> now.Names = set (Array.map moved places))
                return if isKept && after <= before then places, "" else [||], "clash"
        | _ -> return [||], "library"
    }
    |> start

/// LSP's kind of an item.
let private kind =
    function
    | FSharpGlyph.Method
    | FSharpGlyph.OverridenMethod
    | FSharpGlyph.ExtensionMethod -> 2
    | FSharpGlyph.Field -> 5
    | FSharpGlyph.Variable -> 6
    | FSharpGlyph.Class
    | FSharpGlyph.Type
    | FSharpGlyph.Typedef
    | FSharpGlyph.Exception
    | FSharpGlyph.Delegate -> 7
    | FSharpGlyph.Interface -> 8
    | FSharpGlyph.Module
    | FSharpGlyph.NameSpace -> 9
    | FSharpGlyph.Property -> 10
    | FSharpGlyph.Enum
    | FSharpGlyph.Union -> 13
    | FSharpGlyph.EnumMember -> 20
    | FSharpGlyph.Constant -> 21
    | FSharpGlyph.Struct -> 22
    | FSharpGlyph.Event -> 23
    | FSharpGlyph.TypeParameter -> 25
    | _ -> 1

/// Whether a place is in a comment or a string, where no name of the program stands.
let private quiet (text: string) line character =
    let tokenizer = FSharpSourceTokenizer([], None, None)
    let mutable state = FSharpTokenizerLexState.Initial
    let mutable found = false

    for number, text in Seq.indexed (Seq.truncate (line + 1) (text.Split '\n')) do
        let scanner = tokenizer.CreateLineTokenizer text
        let mutable more = true

        while more do
            let token, next = scanner.ScanToken state
            state <- next
            more <- token.IsSome

            match token with
            | Some one when number = line && one.LeftColumn < character && character <= one.RightColumn + 1 ->
                found <- one.ColorClass = FSharpTokenColorKind.Comment || one.ColorClass = FSharpTokenColorKind.String
            | _ -> ()

    found

/// The names that can stand at a place, and where the word there begins.
let complete text line character =
    start (
        async {
            let at = lineOf text line
            let word = QuickParse.GetPartialLongNameEx(at, character - 1)

            match! check text with
            | _ when quiet text line character -> return character, [||]
            | parsed, Some results ->
                let list = results.GetDeclarationListInfo(Some parsed, line + 1, at, word)

                let items =
                    if list.IsError then
                        [||]
                    else
                        list.Items
                        |> Array.map (fun item ->
                            { Label = item.NameInList
                              Insert = item.NameInCode
                              Kind = kind item.Glyph })

                // Names of the language itself are not in the compiler's list.
                let keywords =
                    if word.QualifyingIdents.IsEmpty && word.LastDotPos.IsNone && items.Length > 0 then
                        FSharpKeywords.KeywordsWithDescription
                        |> List.toArray
                        |> Array.map fst
                        |> Array.filter (fun name -> Char.IsLetter name[0])
                        |> Array.map (fun name -> { Label = name; Insert = name; Kind = 14 })
                    else
                        [||]

                return character - word.PartialIdent.Length, Array.append items keywords
            | _ -> return character, [||]
        }
    )

/// The overloads of the method whose arguments stand at a place.
let call text line character =
    start (
        async {
            let position = Position.mkPos (line + 1) character

            match! check text with
            | parsed, Some results ->
                match parsed.FindParameterLocations position with
                | Some around ->
                    let named = around.LongIdEndLocation
                    let methods =
                        results.GetMethods(named.Line, named.Column, lineOf text (named.Line - 1), Some around.LongId)

                    let argument =
                        around.TupleEndLocations
                        |> Array.filter (fun over -> Position.posLt over position)
                        |> Array.length

                    let overloads =
                        methods.Methods
                        |> Array.map (fun one ->
                            let parameters = one.Parameters |> Array.map (fun p -> p.Display.Text)
                            let taken = String.concat ", " parameters

                            { Label = $"{methods.MethodName}({taken}){one.ReturnTypeText.Text}"
                              Parameters = parameters
                              Documentation = documentation one.XmlDoc })

                    let active =
                        overloads
                        |> Array.tryFindIndex (fun one -> one.Parameters.Length > argument)
                        |> Option.defaultValue 0

                    return
                        { Overloads = overloads
                          Active = active
                          Argument = argument }
                | None -> return { Overloads = [||]; Active = 0; Argument = 0 }
            | _ -> return { Overloads = [||]; Active = 0; Argument = 0 }
        }
    )
