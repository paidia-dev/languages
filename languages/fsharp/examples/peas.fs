// Mendel's peas: both parents carry R, round, and r, wrinkled; Y, yellow, and
// y, green. A capital letter wins. What do their children look like?
type Pea = { Shape: string; Colour: string }

let looks (genes: string) =
    { Shape = if genes.Contains 'R' then "round" else "wrinkled"
      Colour = if genes.Contains 'Y' then "yellow" else "green" }

// What a parent hands on is one letter of each kind.
let handedOn = [ "RY"; "Ry"; "rY"; "ry" ]

// What Mendel counted in his garden, 556 peas in all
let counted =
    Map [ { Shape = "round"; Colour = "yellow" }, 315
          { Shape = "round"; Colour = "green" }, 108
          { Shape = "wrinkled"; Colour = "yellow" }, 101
          { Shape = "wrinkled"; Colour = "green" }, 32 ]

List.allPairs handedOn handedOn
|> List.map (fun (mother, father) -> looks (mother + father))
|> List.countBy id
|> List.iter (fun (pea, ways) ->
    let expected = 556.0 * float ways / 16.0
    printfn "%2d in 16: %s, %s" ways pea.Shape pea.Colour
    printfn "   %.0f expected, %d counted" expected counted[pea])
