(* Your code: the tests of the exercise are added after it.
   [deal n cards] gives a card to each of [n] players in turn. *)
let deal n cards =
  let mine player = List.filteri (fun i _ -> i mod n = player) cards in
  List.init n mine
