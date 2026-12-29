// The number of a friend may be missing, and `get` says so in its type: an
// Option[String] is not yet a String. `getOrElse` would make it one.
val numbers = Map("Ada" -> "555-0136", "Ben" -> "555-0199")

@main def call(): Unit =
  val number: String = numbers.get("Cleo")
  println(s"Calling $number …")
