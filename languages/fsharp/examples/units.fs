// In 1983 an airliner ran out of
// fuel in the air: somebody had
// taken pounds for kilograms. With
// units in the types that does not
// compile.
[<Measure>] type kg
[<Measure>] type lb
[<Measure>] type litre

let needed = 22300.0<kg>
let inTheTanks = 7682.0<litre>

let toFill (density: float<kg / litre>) =
    (needed - inTheTanks * density) / density

let show what (fuel: float<litre>) =
    let bar = String.replicate (int (fuel / 1500.0<litre>)) "■"
    printfn "%s %s %.0f litres" what bar fuel

show "right " (toFill 0.803<kg / litre>)

// They took 1.77, but that is pounds. The compiler refuses
// `toFill 1.77<lb / litre>`, so the mistake has to be written:
let mistake = 1.0<kg / lb>
show "theirs" (toFill (1.77<lb / litre> * mistake))
