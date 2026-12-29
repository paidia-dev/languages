(* What Catala's language server takes from the system under it, for a worker of a page: the modules that it
   names, over a pair of channels in memory. Nothing here waits for a clock, so a message is answered before
   the call that gives it returns. *)

module Channel = struct
  type input = {
    mutable text : string;
    mutable at : int;
    mutable more : unit Lwt.u option;
  }

  type output = string -> unit

  let make () = { text = ""; at = 0; more = None }

  let give input text =
    let left = String.length input.text - input.at in
    input.text <- String.sub input.text input.at left ^ text;
    input.at <- 0;
    match input.more with
    | None -> ()
    | Some more ->
      input.more <- None;
      Lwt.wakeup more ()

  (* The next characters, as many as [length] says once they have come. *)
  let rec take input length =
    match length () with
    | Some length when String.length input.text - input.at >= length ->
      let taken = String.sub input.text input.at length in
      input.at <- input.at + length;
      Lwt.return taken
    | _ ->
      let wait, more = Lwt.wait () in
      input.more <- Some more;
      Lwt.bind wait (fun () -> take input length)

  let line input =
    Lwt.map String.trim
      (take input (fun () ->
           Option.map
             (fun at -> at + 1 - input.at)
             (String.index_from_opt input.text input.at '\n')))
end

module Linol_lwt = struct
  module IO_lwt = struct
    type 'a t = 'a Lwt.t

    let ( let+ ) = Lwt.( >|= )
    let ( let* ) = Lwt.( >>= )
    let ( and+ ) = Lwt.both
    let return = Lwt.return
    let failwith = Lwt.fail_with

    type env = Channel.input * Channel.output
    type in_channel = Channel.input
    type out_channel = Channel.output

    let stdin = fst
    let stdout = snd
    let write_string out text = Lwt.return (out text)

    let write out bytes from length =
      write_string out (Bytes.sub_string bytes from length)

    let read input bytes from length =
      Lwt.map
        (fun text -> Bytes.blit_string text 0 bytes from length)
        (Channel.take input (fun () -> Some length))

    let read_line = Channel.line

    let catch f g =
      let bt = Printexc.get_callstack 10 in
      Lwt.catch f (fun exn -> g exn bt)

    let fail exn _ = Lwt.fail exn
  end

  include Linol_lsp.Lsp.Types
  include IO_lwt

  type doc_state = Linol.Server.doc_state

  module Jsonrpc2 = Linol.Jsonrpc2.Make (IO_lwt)
end

(* The page itself waits for a pause before it tells of an edit. *)
module Lwt_unix = struct
  let sleep (_ : float) = Lwt.return_unit
end

module Lwt_io = struct
  type 'mode channel = unit

  let read (_ : [ `Input ] channel) = Lwt.return ""
  let close (_ : _ channel) = Lwt.return_unit

  let write_from_string (_ : [ `Output ] channel) (_ : string) (_ : int) length
      =
    Lwt.return length
end

(* The one other program that the server asks for is catala-format: there is none. *)
module Lwt_process = struct
  type full =
    < stdin : [ `Output ] Lwt_io.channel
    ; stdout : [ `Input ] Lwt_io.channel
    ; stderr : [ `Input ] Lwt_io.channel
    ; status : Unix.process_status Lwt.t >

  let exec ~stdout:_ ~stderr:_ (_ : string * string array) =
    Lwt.return (Unix.WEXITED 127)

  let with_process_full ~timeout:_
      (_ : string * string array)
      (_ : full -> _ Lwt.t) =
    Lwt.fail Not_found
end
