// The table of a league, from the results of its games. An exception that
// nothing catches ends the program: one result has a letter for a number.
let points (result: string) =
    let goals = result.Split '-' |> Array.map int
    if goals[0] > goals[1] then 3
    elif goals[0] = goals[1] then 1
    else 0

for result in [ "2-1"; "0-0"; "3-O" ] do
    printfn "%s gives %d points" result (points result)
