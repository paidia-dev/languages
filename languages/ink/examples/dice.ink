// Chance: a throw of two dice, and a text that is drawn from several.
VAR points = 0

A stranger at the next table shakes a cup. "First to twenty," he says.
-> throw

=== throw ===
- (throws)
~ temp first = RANDOM(1, 6)
~ temp second = RANDOM(1, 6)
~ points += first + second
The dice show {first} and {second}. {~He nods.|He hums.|He looks at the ceiling.} You have {points} points.
{points >= 20: -> won}
+   [Throw again] -> throw

=== won ===
"Beginner's luck," he says. You needed {throw.throws} throws.
-> END
