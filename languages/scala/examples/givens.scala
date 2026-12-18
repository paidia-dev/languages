trait Show[A]:
  extension (a: A) def show: String

given Show[Int]:
  extension (n: Int) def show: String = s"#$n"

given [A: Show] => Show[List[A]]:
  extension (xs: List[A]) def show: String = xs.map(_.show).mkString("[", ", ", "]")

@main def givens(): Unit =
  println(42.show)
  println(List(1, 2, 3).show)
