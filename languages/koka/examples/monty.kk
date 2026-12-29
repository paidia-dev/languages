// Three doors: a car, and two
// goats. You choose one, and the
// host opens another that hides a
// goat. Should you change your
// mind?
import std/num/float64

effect pick
  ctl pick(doors : list<int>) : int  // one of them, by luck

fun game(change : bool) : pick bool
  val car = pick([1,2,3])
  val mine = pick([1,2,3])
  val goat = pick([1,2,3].filter(fn(d) d != car && d != mine))
  val last = if change then 6 - mine - goat else mine
  last == car

// Each `pick` goes on with every door: the average is the chance.
fun chance(play : () -> pick bool) : float64
  with handler
    return(won) if won then 1.0 else 0.0
    ctl pick(doors) doors.map(resume).sum / doors.length.float64
  play()

fun report(what : string, p : float64) : console ()
  val bar = "■".repeat((p * 30.0).round.int)
  println(what ++ bar ++ " " ++ (100.0 * p).show(0) ++ " %")

fun main()
  report("stay   ", chance{ game(False) })
  report("change ", chance{ game(True) })
