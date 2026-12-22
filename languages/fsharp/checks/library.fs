// Async, tasks, agents, lazy values, sequences of files, .NET's library, and exceptions of F#'s own.
open System
open System.IO
open System.Text.Json
open System.Threading
open System.Threading.Tasks

let after (milliseconds: int) value =
    async {
        do! Async.Sleep milliseconds
        return value
    }

printfn "%A" ([ after 60 1; after 20 2; after 40 3 ] |> Async.Parallel |> Async.RunSynchronously)
printfn "%A" (Async.Choice [ after 300 (Some 1); after 20 (Some 2) ] |> Async.RunSynchronously)

let both =
    task {
        let! a = Task.Run(fun () -> 20)
        let! b = after 10 22
        return a + b
    }

printfn "%A" both.Result

type Message = Add of int | Total of AsyncReplyChannel<int>
let agent = MailboxProcessor.Start(fun inbox ->
    let rec loop total = async {
        match! inbox.Receive() with
        | Add n -> return! loop (total + n)
        | Total reply -> reply.Reply total; return! loop total }
    loop 0)
for n in 1..100 do agent.Post(Add n)
printfn "%d" (agent.PostAndReply Total)

let source = new CancellationTokenSource(30)
try Async.RunSynchronously(Async.Sleep Timeout.Infinite, cancellationToken = source.Token)
with :? OperationCanceledException as e -> printfn "%s" (e.GetType().Name)
try Async.RunSynchronously(async { do! Async.Sleep 2000 }, 30)
with :? TimeoutException -> printfn "timed out"
printfn "%A" (Async.Catch(async { return failwith "inside" }) |> Async.RunSynchronously |> function Choice1Of2() -> "fine" | Choice2Of2 e -> e.Message)

let costly = lazy (printfn "computed"; 42)
printfn "%b %d %d %b" costly.IsValueCreated (costly.Force()) costly.Value costly.IsValueCreated
let once = Seq.cache (seq { for n in 1..3 do printf "%d " n; n })
printfn "%d %d" (Seq.sum once) (Seq.length once)

type Order = { Customer: string; Lines: {| Name: string; Price: decimal |} list; Note: string option }
let json = JsonSerializer.Serialize { Customer = "Ada"; Lines = [ {| Name = "tea"; Price = 2.5m |} ]; Note = None }
printfn "%s" json
printfn "%A" (JsonSerializer.Deserialize<Order> json)

File.WriteAllLines("notes.txt", [ "first"; "second" ])
printfn "%A" (File.ReadLines "notes.txt" |> Seq.map String.length |> Seq.toList)
File.Delete "notes.txt"

exception Refused of reason: string * code: int
try raise (Refused("no", 3)) with Refused(reason, code) -> printfn "%s %d" reason code
let attempt f = try f () with e -> printfn "%s: %s" (e.GetType().Name) e.Message
attempt (fun () -> raise (Refused("x", 1)))
attempt (fun () -> invalidArg "size" "too big")
attempt (fun () -> List.head [] |> printfn "%d")
attempt (fun () -> Map.find 1 Map.empty |> printfn "%d")
attempt (fun () -> [ 1 ][5] |> printfn "%d")
attempt (fun () -> Seq.exactlyOne [ 1; 2 ] |> printfn "%d")
attempt (fun () -> int "x" |> printfn "%d")
attempt (fun () -> printfn "%d" (1 / (List.length [])))
attempt (fun () -> match [ 1 ] with [] -> ())
try
    try failwith "a"
    finally printfn "finally"
with Failure message -> printfn "%s" message
let closing () =
    use _ = { new IDisposable with member _.Dispose() = printfn "disposed" }
    printfn "open"

closing ()
Console.Write("name? ")
printfn "[%s] %d" (stdin.ReadLine()) (stdin.ReadToEnd().Split('\n').Length)
eprintfn "to the error stream"
printfn "%s" __SOURCE_FILE__
exit 4
