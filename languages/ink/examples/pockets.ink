// A list holds what the player has. A plus is a choice that stays open.
LIST things = coin, key, apple
VAR pockets = ()
VAR coins_spent = 0

You have ten minutes until the train leaves.
-> market

=== market ===
{The market is loud.|The market is as loud as before.} In your pockets: {LIST_COUNT(pockets) > 0: {pockets}|nothing}.
*   [Pick up the coin at your feet]
    ~ pockets += coin
    -> market
*   {pockets ? coin} [Buy an apple]
    ~ pockets -= coin
    ~ pockets += apple
    ~ coins_spent++
    -> market
*   {coins_spent > 0} [Ask the seller about the key on her table]
    "Yours, I think," she says. "You left it here last year."
    ~ pockets += key
    -> market
+   [Go to the train] -> train

=== train ===
You take your seat with {LIST_COUNT(pockets)} {LIST_COUNT(pockets) == 1: thing|things} in your pockets.
{pockets ? key: At home, the key fits.|At home, the door is locked.}
-> END
