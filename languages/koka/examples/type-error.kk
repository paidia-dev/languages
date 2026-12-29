// The compiler rejects this: `++` joins texts, and 42 is a number. It wants
// to be `42.show`.
fun main()
  println("Seats left: " ++ 42)
