// Darts: from 501 down to nothing, and not a point further. The input has
// the points of each turn, a line each; a turn that goes too far is lost.
import std/os/readline

// At the end of the input `readline` throws, so `Nothing` stands for the end.
fun next-turn() : console maybe<int>
  match try(readline)
    Ok(line) -> line.parse-int
    Error(_) -> Nothing

fun play(left : int) : <console,div> ()
  match next-turn()
    Nothing -> println(left.show ++ " still to go")
    Just(points)
      | points > left ->
          println(points.show ++ " is too much")
          play(left)
      | points == left -> println(points.show ++ ", and out!")
      | True ->
          println(points.show.pad-left(3) ++ " leaves " ++ (left - points).show)
          play(left - points)

fun main()
  play(501)
