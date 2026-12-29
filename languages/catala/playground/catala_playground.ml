(* Catala for the workers of a page: upstream's interpreter for the web, which exports its own functions, and
   the language server behind `languageServer'. Both are in one program, so that a page fetches it once. *)
open Js_of_ocaml

let stdlib = Catala_web_interpreter.stdlib_path

(* The server looks for the stdlib where Catala's build tool puts it in a project. *)
let project = "/page"

let write name content =
  if Sys.file_exists name then Sys_js.update_file ~name ~content
  else Sys_js.create_file ~name ~content

let start send =
  write (project ^ "/clerk.toml") "[project]\ninclude_dirs = [ \".\" ]\n";
  Array.iter
    (fun file ->
      let name = stdlib ^ "/" ^ file in
      if not (Sys.is_directory name) then
        write
          (project ^ "/_build/libcatala/" ^ file)
          (Sys_js.read_file ~name))
    (Sys.readdir stdlib);
  let _ =
    Catala_utils.Global.enforce_options
      ~path_rewrite:(fun f -> (f :> string))
      ~disable_warnings:false ~message_format:Lsp ()
  in
  let input = Page.Channel.make () in
  let server = new Catala_lsp.Server.catala_lsp_server in
  Page.Linol_lwt.Jsonrpc2.(
    Lwt.async (fun () -> run (create ~ic:input ~oc:send (server :> server))));
  Page.Channel.give input

let () =
  (* The server's log *)
  Sys_js.set_channel_flusher stdout ignore;
  Sys_js.set_channel_flusher stderr ignore;
  let give = ref ignore in
  Js.export "languageServer"
    object%js
      method start send =
        give :=
          start (fun text ->
              Js.Unsafe.fun_call send [| Js.Unsafe.inject (Js.string text) |])

      method give text = !give (Js.to_string text)

      (* A file of the server's: a document, or one of the stdlib *)
      method write name content =
        write (Js.to_string name) (Js.to_string content)

      method read name =
        let name = Js.to_string name in
        if Sys.file_exists name then
          Js.some (Js.string (Sys_js.read_file ~name))
        else Js.null
    end
