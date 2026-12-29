// Three people want the last four seats at the same moment. An agent takes one
// message after the other, so no seat is ever sold twice.
type Message = Buy of name: string * seats: int * AsyncReplyChannel<bool>

let office =
    MailboxProcessor.Start(fun inbox ->
        let rec sell left =
            async {
                let! (Buy(name, seats, reply)) = inbox.Receive()
                printfn "%s wants %d (%d left)." name seats left
                reply.Reply(seats <= left)
                return! sell (if seats <= left then left - seats else left)
            }

        sell 4)

let buyer name seats (thinks: int) =
    async {
        do! Async.Sleep thinks
        let! sold = office.PostAndAsyncReply(fun reply -> Buy(name, seats, reply))
        return if sold then $"{name} goes to the show." else $"{name} stays at home."
    }

[ buyer "Ada" 2 200; buyer "Ben" 3 100; buyer "Cleo" 1 300 ]
|> Async.Parallel
|> Async.RunSynchronously
|> Array.iter (printfn "%s")
