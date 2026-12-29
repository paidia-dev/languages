// Who did best at the Olympic games? That depends on the rule. `ranking` asks
// for one, and the compiler hands it the `given` that is in scope.
case class Team(name: String, gold: Int, silver: Int, bronze: Int)

// Paris 2024, the first seven by gold
val teams = List(
  Team("United States", 40, 44, 42),
  Team("China", 40, 27, 24),
  Team("Japan", 20, 12, 13),
  Team("Australia", 18, 19, 16),
  Team("France", 16, 26, 22),
  Team("Netherlands", 15, 7, 12),
  Team("Great Britain", 14, 22, 29),
)

def ranking(using rule: Ordering[Team]): Unit =
  for (team, i) <- teams.sorted.zipWithIndex do println(s" ${i + 1} ${team.name}")

object Gold:
  given Ordering[Team] = Ordering.by(t => (-t.gold, -t.silver, -t.bronze))

object All:
  given Ordering[Team] = Ordering.by(t => -(t.gold + t.silver + t.bronze))

@main def olympics(): Unit =
  println("The most gold:")
  { import Gold.given; ranking }
  println("The most medals:")
  { import All.given; ranking }
