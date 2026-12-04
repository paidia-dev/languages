// `exn` is an effect too: `safe-div` says in its type that it may throw,
// and `try` turns the effect into a value.
fun safe-div(x : int, y : int) : exn int
  if y == 0 then throw("division by zero") else x / y

fun main()
  println(safe-div(10, 2).show)
  match try({ safe-div(1, 0) })
    Error(e) -> println("caught: " ++ e.message)
    Ok(v) -> println(v.show)
