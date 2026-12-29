(* A compiler: a sum becomes code
   for a machine that works on a
   stack, as WebAssembly and the
   JVM do. *)
datatype sum = Num of int | Plus of sum * sum | Times of sum * sum
datatype code = Push of int | Add | Multiply

fun compile (Num n) = [Push n]
  | compile (Plus (a, b)) = compile a @ compile b @ [Add]
  | compile (Times (a, b)) = compile a @ compile b @ [Multiply]

fun step (Push n, stack) = n :: stack
  | step (Add, a :: b :: rest) = b + a :: rest
  | step (Multiply, a :: b :: rest) = b * a :: rest

fun word (Push n) = "push " ^ Int.toString n
  | word Add = "add"
  | word Multiply = "multiply"

fun run (now, stack) =
  let val after = step (now, stack) in
    print (StringCvt.padRight #" " 12 (word now));
    print (String.concatWith " " (map Int.toString (rev after)) ^ "\n");
    after
  end

val code = compile (Plus (Num 2, Times (Num 3, Num 4)))
val result = foldl run [] code
