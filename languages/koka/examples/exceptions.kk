// The bill for a dinner, in cents, shared by all who are there. `exn` in its
// type says that `share` may throw, and `try` makes a value of what is thrown.
fun share(cents : int, people : int) : exn string
  if people <= 0 then throw("nobody is there to pay") else
    val each = cents / people
    val rest = cents % people
    each.show ++ " each, and " ++ rest.show ++ " for the tip"

fun report(cents : int, people : int) : console ()
  match try({ share(cents, people) })
    Ok(text) -> println(people.show ++ " people: " ++ text)
    Error(e) -> println(people.show ++ " people: " ++ e.message)

fun main()
  [4, 7, 0].foreach fn(people) report(8650, people)
