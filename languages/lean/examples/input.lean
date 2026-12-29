/-- Lines of at most `width` letters, each as full as it can be. -/
def breakLines (width : Nat) :
    List String → List String → List (List String)
  | line, [] => [line]
  | line, word :: words =>
    if (" ".intercalate (line ++ [word])).length ≤ width then
      breakLines width (line ++ [word]) words
    else
      line :: breakLines width [word] words

/-- The spaces between the words are shared out, the first ones to
the left, so that the line ends at the edge. -/
def fill (width : Nat) (line : List String) : String :=
  let free := width - (line.map (·.length)).sum
  let gaps := line.length - 1
  String.join <| line.mapIdx fun i word =>
    if i = gaps then word else
      let more := if i < free % gaps then 1 else 0
      word.pushn ' ' (free / gaps + more)

/-- Sets the text of the field Input as a newspaper does. The field
Arguments has the width. -/
def main (args : List String) : IO Unit := do
  let width := (args.head?.bind (·.toNat?)).getD 32
  let stdin ← IO.getStdin
  let mut words := []
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    words := words ++ (line.trimAscii.toString.splitOn " ")
  let set := breakLines width [] words
  for line in set.dropLast do IO.println (fill width line)
  IO.println (" ".intercalate set.getLast!)
