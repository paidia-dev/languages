// Async workflows, and an agent that keeps a state: they take turns on the page's one thread.
type Message =
    | Add of int
    | Total of AsyncReplyChannel<int>

let counter =
    MailboxProcessor.Start(fun inbox ->
        let rec loop total =
            async {
                match! inbox.Receive() with
                | Add n -> return! loop (total + n)
                | Total reply ->
                    reply.Reply total
                    return! loop total
            }

        loop 0)

let work name milliseconds =
    async {
        do! Async.Sleep(milliseconds: int)
        printfn "%s done" name
        counter.Post(Add milliseconds)
        return milliseconds
    }

let results = [ work "a" 300; work "b" 100; work "c" 200 ] |> Async.Parallel |> Async.RunSynchronously

printfn "%A" results
printfn "total %d" (counter.PostAndReply Total)
