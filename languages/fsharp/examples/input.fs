// How many ancestors did you have in the year 1000? The input is the year of
// your birth, and the first argument the years from parent to child, or 28.
open System

[<EntryPoint>]
let main arguments =
    let gap = if arguments.Length > 0 then int arguments[0] else 28
    printf "In which year were you born? "

    let born =
        match Int32.TryParse(Console.ReadLine()) with
        | true, year -> year
        | _ -> 2000

    printfn "%d" born

    for back in [ 1; 2; 3; 5; 10; 20 ] do
        printfn "around %d: %10d ancestors" (born - back * gap) (pown 2L back)

    let places = pown 2L ((born - 1000) / gap)
    printfn "in 1000: %d ancestors," places
    printfn "but only 300 million people lived."
    printfn "So many of yours are the same people."
    0
