// An exception that nothing catches ends the program, with its trace.
let prices = Map [ "tea", 2; "cake", 3 ]

let price item =
    match Map.tryFind item prices with
    | Some price -> price
    | None -> failwith $"nothing called {item} is for sale"

printfn "tea: %d" (price "tea")
printfn "pie: %d" (price "pie")
