// The functions are in a file of their own.
INCLUDE numbers.ink

-> bridge

=== bridge ===
- (crossing)
You cross the bridge for the {ordinal(crossing)} time. {The troll is asleep.|The troll opens an eye.|"You again," says the troll.}
+   {crossing < 3} [Turn around] -> bridge
*   [Go on into the forest] -> END
