// Handlers: a state effect, and nondeterminism that resumes twice.
effect state<s>
  fun get() : s
  fun set(x : s) : ()

fun counter() : <state<int>> int
  set(get() + 1)
  set(get() * 10)
  get()

fun run-state(init : int, action : () -> <state<int>|e> a) : e a
  var s := init
  with handler
    fun get() s
    fun set(x) s := x
  action()

effect choice
  ctl flip() : bool

fun pairs() : choice list<(int, int)>
  val a = if flip() then 1 else 2
  val b = if flip() then 10 else 20
  [(a, b)]

fun all-pairs() : list<(int, int)>
  with handler
    return(x) x
    ctl flip()
      val yes : list<(int, int)> = resume(True)
      yes ++ resume(False)
  pairs()

fun main()
  println(run-state(4, counter))
  println(all-pairs().show)
