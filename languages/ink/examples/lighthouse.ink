// Each choice opens a way through the story.
VAR lamp = false

-> path

=== path ===
The storm has put out the lighthouse. A path leads up to its door, another one down to the boats.
*   [Climb to the lighthouse] -> door
*   [Go down to the boats] -> boats

=== boats ===
Between two boats you find a lamp. It still burns.
~ lamp = true
+   [Take it up to the lighthouse] -> door

=== door ===
The door stands open. Inside it is {lamp: bright enough to see the stairs|too dark to see your hand}.
+   {lamp} [Climb the stairs] -> light
+   {not lamp} [Go back and look for a light] -> boats

=== light ===
You hold your lamp to the wick, and the great light turns again.
Far out, a ship changes its course.
-> END
