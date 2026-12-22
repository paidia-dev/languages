// The language: unions, records, active patterns, computation expressions, units, objects, inline
// functions, quotations, and the code in its library that is written for optimized loops.
module Program

open System
open System.Collections.Generic
open Microsoft.FSharp.Quotations

type Shape =
    | Circle of radius: float
    | Rectangle of width: float * height: float
    | Empty

    member shape.Area =
        match shape with
        | Circle r -> Math.PI * r * r
        | Rectangle(w, h) -> w * h
        | Empty -> 0.0

[<Struct>]
type Point = { X: int; Y: int } with static member (+)(a, b) = { X = a.X + b.X; Y = a.Y + b.Y }

type Tree<'a when 'a: comparison> =
    | Leaf
    | Node of Tree<'a> * 'a * Tree<'a>

module Tree =
    let rec insert value tree =
        match tree with
        | Leaf -> Node(Leaf, value, Leaf)
        | Node(left, here, right) when value < here -> Node(insert value left, here, right)
        | Node(left, here, right) when value > here -> Node(left, here, insert value right)
        | same -> same

    let rec toSeq tree =
        seq {
            match tree with
            | Leaf -> ()
            | Node(left, here, right) ->
                yield! toSeq left
                yield here
                yield! toSeq right
        }

let (|Even|Odd|) n = if n % 2 = 0 then Even else Odd

let (|Prefix|_|) (start: string) (text: string) =
    if text.StartsWith(start, StringComparison.Ordinal) then Some(text.Substring start.Length) else None

type MaybeBuilder() =
    member _.Bind(value, next) = Option.bind next value
    member _.Return value = Some value
    member _.ReturnFrom(value: _ option) = value

let maybe = MaybeBuilder()

type IGreeter =
    abstract Greet: string -> string

type Animal(name: string) =
    let mutable meals = 0
    member _.Name = name
    member val Mood = "calm" with get, set
    abstract Sound: string
    default _.Sound = "..."
    member this.Eat() = meals <- meals + 1; $"{name} ate {meals}, says {this.Sound}"

type Dog() =
    inherit Animal "Dog"
    override _.Sound = "woof"

[<Measure>]
type kg

let inline twice x = x + x
let rec factorial n = if n <= 1I then 1I else n * factorial (n - 1I)
let rec even n = n = 0 || odd (n - 1)
and odd n = n <> 0 && even (n - 1)

[<EntryPoint>]
let main args =
    for shape in [ Circle 1.5; Rectangle(2.0, 3.0); Empty ] do
        printfn "%A %.3f" shape shape.Area

    printfn "%A" ({ X = 1; Y = 2 } + { X = 3; Y = 4 })
    let tree = List.fold (fun tree value -> Tree.insert value tree) Leaf [ 5; 2; 8; 1; 9; 2 ]
    printfn "%A" (Tree.toSeq tree |> List.ofSeq)
    printfn "%A" tree
    printfn "%s" (String.concat " " [ for n in 1..4 -> match n with Even -> $"{n} even" | Odd -> $"{n} odd" ])
    match "prefix-rest" with
    | Prefix "prefix-" rest -> printfn "%s" rest
    | _ -> printfn "none"

    let add first second =
        maybe {
            let! a = first
            let! b = second
            return a + b
        }

    printfn "%A %A" (add (Some 1) (Some 2)) (add (Some 1) None)
    let greeter = { new IGreeter with member _.Greet name = "hello " + name }
    printfn "%s" (greeter.Greet "you")
    let dog = Dog(Mood = "glad")
    printfn "%s; %s; %s" (dog.Eat()) (dog.Eat()) dog.Mood
    printfn "%d %.1f %s" (twice 4) (twice 1.5) (twice "ab")
    printfn "%A %O" (3.0<kg> * 2.0) (3.5<kg>)
    printfn "%O" (factorial 30I)
    printfn "%b" (even 1000)
    printfn "%A" <@ fun x -> x + 1 @>
    printfn "%s" (match <@ 1 + 2 @> with Patterns.Call(None, info, _) -> info.Name | _ -> "?")

    // What printing knows: options, results, maps, nested and long values, functions, objects.
    printfn "%A" [ Some 1; None ]
    printfn "%A" ([ Ok 3; Error "bad" ]: list<Result<int, string>>)
    printfn "%A" (Map [ 2, "b"; 1, "a" ], Set [ 3; 1; 2 ])
    printfn "%A" [ for n in 1..120 -> n * n ]
    printfn "%A" (Array2D.init 2 3 (fun i j -> i * j))
    printfn "%A" (dict [ "one", 1 ])
    printfn "%A" ("text", 'c', 1.0, 2.5f, 3m, 4L, 5uy, true, ())
    printfn "%A" (DateTime(2026, 2, 3))
    printfn "%5d|%-5d|%05d|%+d|%x|%o|%e|%g|%10.3f|%c|%O|%%" 42 42 42 42 255 8 1234.5 0.0001 3.14159 'z' (Some 1)
    printfn $"{1.5:F2} %d{7} {[ 1; 2 ]} {{}}"
    printfn "%s" (sprintf "%*d" 6 42)

    // Collections, and comparison and equality of structure.
    printfn "%A" (List.sort [ (2, "b"); (1, "z"); (2, "a") ])
    printfn "%b %b" ([ 1; 2 ] = [ 1; 2 ]) ([| 1 |] = [| 1 |])
    printfn "%d" (compare (Circle 1.0) (Circle 2.0))
    printfn "%A" ([ 1..10 ] |> List.partition (fun n -> n % 3 = 0))
    printfn "%A" (Seq.unfold (fun (a, b) -> Some(a, (b, a + b))) (0, 1) |> Seq.take 12 |> Seq.toList)
    printfn "%A" ([ 1..10 ] |> Seq.windowed 3 |> Seq.map Array.sum |> Seq.toArray)
    printfn "%A" (Array.groupBy (fun (s: string) -> s.Length) [| "a"; "bb"; "c" |])
    printfn "%A" (List.allPairs [ 1; 2 ] [ 'a'; 'b' ] |> List.unzip)
    printfn "%.4f" (List.averageBy float [ 1..7 ])
    printfn "%d" (Seq.sumBy (fun n -> n &&& 3) (seq { 0..100 }))
    printfn "%d" (Array.Parallel.map (fun n -> n * 2) [| 1..100 |] |> Array.sum)
    let cells = Dictionary<string, int>()
    cells["a"] <- 1
    match cells.TryGetValue "a" with
    | true, value -> printfn "found %d" value
    | _ -> printfn "none"
    let mutable sum = 0
    for i in 10 .. -3 .. 0 do sum <- sum + i
    while sum > 5 do sum <- sum / 2
    printfn "%d %A" sum args
    printfn "%d" (int 'a' + int 3.9 + int "12" + int -3.9)
    printfn "%d %d %d" (-7 / 2) (-7 % 3) (Int32.MaxValue + 1)
    0
