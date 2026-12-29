// The sign on a shop's door, tested for a whole day in no time. `sign` asks
// for the hour, and its type says so. Who answers: a clock, or a test?
effect fun hour() : int

fun sign() : hour string
  val h = hour()
  if h < 9 then "Good morning! We open in " ++ (9 - h).show ++ " h"
  elif h == 13 then "Out for lunch"
  elif h < 18 then "Come in"
  else "Sorry, closed"

// Runs the action as if it were that hour.
fun at(h : int, action : () -> <hour|e> a) : e a
  with fun hour() h
  action()

fun main()
  list(6, 20).foreach fn(h)
    println(h.show.pad-left(2) ++ ":00  " ++ at(h, sign))
