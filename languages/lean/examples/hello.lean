def greet (name : String) : String :=
  s!"Hello, {name}!"

#eval greet "Lean"

def double (n : Nat) : Nat := n + n

#eval double 21
#check double
#check @List.map
