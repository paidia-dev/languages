// The trace of an exception that nothing catches, through closures, a sequence and an async workflow.
type Account = { Name: string; Balance: decimal }

let withdraw amount account =
    if amount > account.Balance then
        invalidOp $"{account.Name} has only {account.Balance}"

    { account with Balance = account.Balance - amount }

let each amounts account =
    let left = amounts |> List.fold (fun account amount -> withdraw amount account) account
    left

let later account =
    async {
        do! Async.Sleep 1
        return each [ 5m; 7m ] account
    }

printfn "%A" (each [ 1m; 2m ] { Name = "Ada"; Balance = 10m })
printfn "%A" (Async.RunSynchronously(later { Name = "Bob"; Balance = 10m }))
