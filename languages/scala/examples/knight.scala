// A knight visits every square of
// the board, and none twice. Its
// rule: go where the fewest ways
// lead on.
val size = 8
type Square = (Int, Int)

def next(from: Square, path: List[Square]): Seq[Square] =
  for
    x <- 0 until size
    y <- 0 until size
    if ((x - from._1) * (y - from._2)).abs == 2 // a knight's move
    if !path.contains((x, y))
  yield (x, y)

@annotation.tailrec
def tour(path: List[Square]): List[Square] =
  next(path.head, path).minByOption(next(_, path).size) match
    case Some(square) => tour(square :: path)
    case None => path.reverse

@main def knight(): Unit =
  val path = tour(List((0, 0)))
  for y <- 0 until size do
    for x <- 0 until size do
      val step = path.indexOf((x, y))
      print(f"\u001b[${31 + 6 * step / path.size}m${step + 1}%4d")
    println()
