(* The library behind the Twelf playground, in place of Twelf's own build/twelf-wasi.sml: Twelf's
 * front end on one text, called from JavaScript.
 *
 *   allocate n   a buffer of n bytes for the text; the caller fills it
 *   check ()     Twelf.loadString on the text. Each message goes to stdout as Twelf hands it over.
 *                Before it come a byte 2, the last line Twelf has read (`12.1-12.1', from 1) and a
 *                byte 3, after it a byte 4; an error that ends the check begins with a byte 1
 *                (errors.patch). What Twelf prints on its own has none of them.
 *   outline ()   the same for the editor, with no query run: only errors are printed. Then each
 *                constant of the signature, between a byte 2 and a byte 4: the place of its type,
 *                or of its definition if it has no type (two byte offsets, or -1 -1), its name, and
 *                its declaration as Twelf prints it, a byte 31 between them.
 *
 * Each gives 0, or 1 if Twelf stopped at an error. *)

val text : CharArray.array option ref = ref NONE

val e = _export "allocate" public: (int -> CharArray.array) -> unit;
val _ = e (fn size =>
  let val a = CharArray.array (size, #" ") in text := SOME a; a end)

fun source () = case !text of SOME a => CharArray.vector a | NONE => ""
fun size () = case !text of SOME a => CharArray.length a | NONE => 0

fun code Twelf.OK = 0
  | code Twelf.ABORT = 1

(* Twelf reads a line when it needs it, so the last one it has read ends the declaration that a
 * message is about. *)
fun reached () = Paths.toString (Paths.Reg (size (), size ()))

val _ = Msg.setMessageFunc (fn s => print ("\002" ^ reached () ^ "\003" ^ s ^ "\004"))

val e = _export "check" public: (unit -> int) -> unit;
val _ = e (fn () => code (Twelf.loadString (source ())))

(* The text for `outline': a query searches as long as it likes, so `%query' and `%querytabled' get
 * the bound 0, with which Twelf checks the query's types and runs nothing; the other searches,
 * `%fquery', `%solve', `%define', `%prove' and `%establish', are blanked. What stays keeps its
 * place. *)
fun quiet text =
  let
    val a = CharArray.tabulate (String.size text, fn i => String.sub (text, i))
    fun blank (i, j) =
      if i >= j then ()
      else (if CharArray.sub (a, i) = #"\n" then () else CharArray.update (a, i, #" ");
            blank (i + 1, j))
    fun next s = case Lexer.Stream.expose s of
        Lexer.Stream.Cons ((t, Paths.Reg r), s) => (t, r, s)
      | Lexer.Stream.Empty => (Lexer.EOF, (0, 0), s)
    fun toDot (from, s) = case next s of
        (Lexer.EOF, _, _) => blank (from, CharArray.length a)
      | (Lexer.DOT, (_, j), s) => (blank (from, j); go s)
      | (_, _, s) => toDot (from, s)
    and bound s =
      let
        val (_, _, s) = next s
        val (t, (i, j), s) = next s
      in
        case t of
          Lexer.ID _ => (blank (i, j); CharArray.update (a, i, #"0"); go s)
        | _ => go s
      end
    and go s = case next s of
        (Lexer.EOF, _, _) => ()
      | (Lexer.QUERY, _, s) => bound s
      | (Lexer.QUERYTABLED, _, s) => bound s
      | (Lexer.FQUERY, (i, _), s) => toDot (i, s)
      | (Lexer.SOLVE, (i, _), s) => toDot (i, s)
      | (Lexer.DEFINE, (i, _), s) => toDot (i, s)
      | (Lexer.PROVE, (i, _), s) => toDot (i, s)
      | (Lexer.ESTABLISH, (i, _), s) => toDot (i, s)
      | (_, _, s) => go s
  in
    (go (Lexer.lexStream (TextIO.openString text)) handle Lexer.Error _ => ();
     CharArray.vector a)
  end

fun place cid = case Origins.originLookup cid of
    (_, SOME occ) =>
      let val Paths.Reg (i, j) = Paths.occToRegionClause occ Paths.top
      in Int.toString i ^ " " ^ Int.toString j end
  | _ => "-1 -1"

val e = _export "outline" public: (unit -> int) -> unit;
val _ = e (fn () =>
  let
    val _ = Global.chatter := 0
    val status = Twelf.loadString (quiet (source ()))
    val (size, _) = IntSyn.sgnSize ()
    fun constant cid =
      if cid >= size then ()
      else (print ("\002" ^ (place cid handle _ => "-1 -1")
                   ^ "\031" ^ Names.qidToString (Names.conDecQid (IntSyn.sgnLookup cid))
                   ^ "\031" ^ Print.conDecToString (IntSyn.sgnLookup cid) ^ "\004");
            constant (cid + 1))
  in
    constant 0; code status
  end)
