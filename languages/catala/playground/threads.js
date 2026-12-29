// biome-ignore-all lint/correctness/noUnusedVariables: js_of_ocaml finds each primitive by its Provides comment
// linol links OCaml's threads, for a kind of channel that is not used here: a worker has one thread.
//Provides: caml_thread_initialize const
function caml_thread_initialize() {
  return 0;
}
//Provides: caml_thread_self const
function caml_thread_self() {
  return 0;
}
//Provides: caml_thread_id const
function caml_thread_id() {
  return 0;
}
