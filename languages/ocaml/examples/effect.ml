open Effect
open Effect.Deep

type _ Effect.t += Ask : int Effect.t

(* Runs [f], answering each [Ask] with [answer]. *)
let with_answer (answer : int) f =
  try_with f ()
    {
      effc =
        (fun (type a) (e : a Effect.t) ->
          match e with
          | Ask -> Some (fun (k : (a, _) continuation) -> continue k answer)
          | _ -> None);
    }

let () =
  let total = with_answer 20 (fun () -> perform Ask + perform Ask + 2) in
  Printf.printf "total = %d\n" total
