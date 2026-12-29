// A night that begins again and again. The story counts by itself how
// often you were in a place, and tells it in other words each time.
VAR key = false

-> platform

=== platform ===
{The last train leaves at midnight. It is two minutes to.|Two minutes to midnight. Were you not here a moment ago?|Two minutes to midnight. You have stopped being surprised.}
+   [Wait for the train] -> wait
+   {not key} [Ask the woman on the bench] -> woman
+   {key} [Wind up the station clock] -> clock

=== wait ===
A whistle blows, far away. The lamps go out and on again, and you stand where you stood before.
-> platform

=== woman ===
"It will not come," she says. "Not as long as that clock stands still." She puts a small key into your hand.
~ key = true
-> platform

=== clock ===
Twelve strokes. Two lights come out of the dark, and the train stops in front of you. You have waited for it {platform} times.
-> END
