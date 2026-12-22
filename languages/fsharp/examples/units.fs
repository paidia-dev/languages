// Units of measure: the compiler checks them, and they cost nothing at run time.
[<Measure>] type m
[<Measure>] type s
[<Measure>] type km
[<Measure>] type h

let metres (distance: float<km>) = distance * 1000.0<m / km>
let seconds (time: float<h>) = time * 3600.0<s / h>

let speed (distance: float<m>) (time: float<s>) = distance / time

let marathon = 42.195<km>
let record = 1.99<h>

printfn "%.2f m/s" (speed (metres marathon) (seconds record))

// `speed marathon record` would not compile: it has kilometres where metres belong.

let g = 9.81<m / s^2>
let fall (time: float<s>) = 0.5 * g * time * time

for time in [ 1.0<s> .. 1.0<s> .. 3.0<s> ] do
    printfn "after %.0f s: %.1f m" time (fall time)
