open FParsec
open Shop

let line =
    many1SatisfyL isLetter "a name" .>> spaces .>>. pfloat
    |>> fun (name, price) -> { Name = name; Price = decimal price }

let lines = sepBy1 line (pchar ',' >>. spaces) .>> eof

match run lines "tea 2.5, cake 4" with
| Success(found, _, _) -> printfn "%A %M" (List.map _.Name found) (Basket.total found)
| Failure(message, _, _) -> printfn "%s" message

match run lines "tea 2.5, 4" with
| Success(found, _, _) -> printfn "%A" found
| Failure(message, _, _) -> printfn "%s" message
