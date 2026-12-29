(* Three voices sing a round. Each
   is a loop of its own: the effect
   [Next] stops it, and lets
   another voice sing. *)
type _ Effect.t += Next : unit Effect.t

let next () = Effect.perform Next

let sing voice () =
  for _ = 1 to voice do next () done;
  let line words =
    Printf.printf "\027[%dm%*s%s\n" (34 + voice) (4 * voice) "" words;
    next () in
  line "Row, row, row your boat,";
  line "gently down the stream.";
  line "Merrily, merrily,";
  line "merrily, merrily,";
  line "life is but a dream!"

(* The voices wait in a queue: first come, first served. *)
let round voices =
  let queue = Queue.create () in
  for voice = 0 to voices - 1 do Queue.push (sing voice) queue done;
  while not (Queue.is_empty queue) do
    match Queue.pop queue () with
    | () -> ()
    | effect Next, rest ->
        Queue.push (Effect.Deep.continue rest) queue
  done

let () = round 3
