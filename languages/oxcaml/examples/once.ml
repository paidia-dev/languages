(* A ticket is good for one ride. [unique] says that nobody else holds this
   ticket, and who takes it that way takes it for good. *)
type ticket = { seat : int }

let ride (ticket @ unique) =
  let { seat } = ticket in
  Printf.printf "Seat %d has left.\n" seat

let sell seat : ticket @ unique = { seat }

let () =
  let ticket = sell 12 in
  ride ticket;
  ride (sell 7)
  (* Write `ride ticket` twice: the compiler has already seen that ticket. *)
