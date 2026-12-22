// A small language as a union type, and functions that match on it.
type Expression =
    | Number of int
    | Variable of string
    | Sum of Expression * Expression
    | Product of Expression * Expression

let rec value names expression =
    match expression with
    | Number n -> Some n
    | Variable name -> Map.tryFind name names
    | Sum(a, b) -> both (+) names a b
    | Product(a, b) -> both (*) names a b

and both combine names a b =
    match value names a, value names b with
    | Some x, Some y -> Some(combine x y)
    | _ -> None

let rec simplify expression =
    match expression with
    | Sum(a, b) ->
        match simplify a, simplify b with
        | Number 0, e | e, Number 0 -> e
        | a, b -> Sum(a, b)
    | Product(a, b) ->
        match simplify a, simplify b with
        | Number 0, _ | _, Number 0 -> Number 0
        | Number 1, e | e, Number 1 -> e
        | a, b -> Product(a, b)
    | other -> other

let expression = Sum(Product(Number 1, Variable "x"), Product(Number 0, Variable "y"))

printfn "%A" expression
printfn "%A" (simplify expression)
printfn "%A" (value (Map [ "x", 6; "y", 7 ]) expression)
printfn "%A" (value Map.empty expression)
