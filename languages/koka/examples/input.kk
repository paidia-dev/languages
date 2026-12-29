// The input is the field below the code: here a name, then a number a line.
import std/os/readline

// At the end of the input `readline` throws, so `Nothing` stands for the end.
fun next-line() : console maybe<string>
  match try(readline)
    Ok(line) -> Just(line)
    Error(_) -> Nothing

fun total(sum : int) : <console,div> int
  match next-line()
    Just(line) -> total(sum + line.parse-int.default(0))
    Nothing    -> sum

fun main()
  val name = next-line().default("world")
  println("Hello, " ++ name)
  println(total(0))
