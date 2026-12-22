// Standard input, and the program's arguments.
open System

[<EntryPoint>]
let main args =
    printf "What is your name? "

    match Console.ReadLine() with
    | null
    | "" -> printfn "Hello, whoever you are!"
    | name -> printfn $"Hello, {name}!"

    let rest = Seq.initInfinite (fun _ -> Console.ReadLine()) |> Seq.takeWhile (isNull >> not)
    printfn "%d more lines, %d arguments: %A" (Seq.length rest) args.Length args
    0
