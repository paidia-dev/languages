[<Struct>]
type Range = { A: int64; B: int64 }
type Entity = { Name: string; mutable Hits: int }
type Env = { N: int; Items: Map<string, int> }
let step (bulk: string) (own: bool) (g: obj) (amap: obj) (ad: obj) (m: Range) (env: Env) (e: Entity) =
    e.Hits <- e.Hits + 1
    if e.Hits > 1 then failwithf "seen %s twice" e.Name
    { env with N = env.N + 1 }
let addAll bulk own g amap ad m root (env: Env) (es: Entity list) =
    if es.IsEmpty then env else
    let env = List.fold (step bulk own g amap ad m) env es
    let es = Array.ofList es
    { env with Items = if root then Map.ofArray (es |> Array.map (fun e -> e.Name, 1)) else env.Items }
let run n =
    let es = List.init n (fun i -> { Name = string i; Hits = 0 })
    addAll "b" true (obj ()) (obj ()) (obj ()) { A = 1L; B = 2L } (n % 2 = 0) { N = 0; Items = Map.empty } es
let mutable total = 0
for i in 1 .. 3000 do total <- total + (run (i % 7)).N
printfn "%d" total
