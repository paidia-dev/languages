def main (args : List String) : IO Unit := do
  let stdin ← IO.getStdin
  let line ← stdin.getLine
  let name := if line.trimAscii.isEmpty then "world" else line.trimAscii.toString
  IO.println s!"Hello, {name}!"
  IO.println s!"Arguments: {args}"
