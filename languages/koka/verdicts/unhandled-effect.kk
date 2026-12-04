// `throw` needs the `exn` effect, which this `risky` does not declare.
fun risky() : int
  throw("no")

fun main()
  println(risky())
