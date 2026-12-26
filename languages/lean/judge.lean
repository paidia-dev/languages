/-
A verdict for each theorem that a page asks for (program.ts, docs/plan.md L92), in two processes, one after the
other. Lean maps the files of a module into memory once in a process, and copies them for a second
environment: with `import Lean` that would take 2 GiB more.

    lean --run judge.lean page <hidden.lean> <tests.lean> <page>
    lean --run judge.lean text <hidden.lean> <tests.lean> <page> <text.olean>

The first reads the page: `tests.lean` declares the wanted theorems with `sorry` in place of a proof, after the
hidden lines. What they declare is written to `page`; where they are wrong, the exit status is 2.
The second judges `text.olean`, which is what Lean made of the whole text, the hidden lines and the reader's. Nothing of the reader's runs here, and nothing that
ran there is believed: the kernel checks each of the text's declarations again.
The report is that of `Report` in languages/checks.ts; or one line, `wrong` and what is wrong with the page's
tests, or `refused` and why the kernel does not take the text.
-/
import Lean.Elab.Frontend
import Lean.Replay
import Lean.Util.CollectAxioms

open Lean

/-- Says one event of the report. -/
def say (event : String) (text : String := "") : IO Unit := do
  let text := (text.replace "\\" "\\\\").replace "\n" "\\n"
  IO.println (if text.isEmpty then event else s!"{event} {text}")
  (← IO.getStdout).flush

/-- Lean's own axioms, on which its tactics rest. -/
def standard : List Name := [``propext, ``Classical.choice, ``Quot.sound]

/-- The constants that a declaration names, in its value too if `values`. -/
def named (info : ConstantInfo) (values := true) : Array Name :=
  let inside := match info with
    | .inductInfo i => i.ctors.toArray
    | _ => if values then (info.value? (allowOpaque := true)).elim #[] (·.getUsedConstants) else #[]
  info.type.getUsedConstants ++ inside

/-- What `start` names, directly or not, among the declarations that `find?` has. -/
partial def reached (find? : Name → Option ConstantInfo) (start : Array Name) : NameSet := Id.run do
  let mut seen : NameSet := {}
  let mut todo := start
  while h : todo.size > 0 do
    let name := todo.back
    todo := todo.pop
    if seen.contains name then continue
    seen := seen.insert name
    if let some info := find? name then todo := todo ++ named info
  return seen

/-- What a page declares, as the first process leaves it to the second. -/
structure Page where
  constants : Array ConstantInfo
  /-- What the tests leave open, in their order. -/
  asked : Array Name
  /-- The axioms that a proof may rest on. -/
  allowed : Array Name

/-- What the declarations of a page and of a text rest on. -/
structure Both where
  /-- What the text imports, and with its own declarations. -/
  base : Environment
  text : Environment
  page : Std.HashMap Name ConstantInfo
  /-- `base` with the page's notation, to write a statement as the page does. -/
  shown : Environment

/-- Whether somebody wrote the name, and not Lean, as in `total.match_1`. -/
def isWritten (name : Name) : Bool := !(privateToUserName name).isInternalDetail

/-- What two expressions name, side by side, if they are the same but for those names. -/
def paired (a b : Expr) : Option (Array (Name × Name)) :=
  let pairs := a.getUsedConstants.zip b.getUsedConstants
  let other := Std.HashMap.ofList pairs.toList
  let renamed := a.replace fun
    | .const name levels => some (.const (other.getD name name) levels)
    | _ => none
  if renamed == b then some pairs else none

/-- A type of the text with the universes of the page's declaration in place of its own. -/
def withLevels (of : ConstantInfo) (as : ConstantInfo) (e : Expr) : Expr :=
  e.instantiateLevelParams of.levelParams (as.levelParams.map .param)

/--
Fails, with why, unless the text's `other` says the same as the page's `name`. The names of definitions
may differ: Lean makes some itself, and reuses one from an earlier definition, so they depend on what else is in a
file. `within` is what somebody wrote that led here.
-/
partial def Both.compare (both : Both) (within name other : Name) :
    ExceptT String (StateM (Std.HashSet (Name × Name))) Unit := do
  if (← get).contains (name, other) then return
  modify (·.insert (name, other))
  let within := if isWritten name then name else within
  let differs := s!"`{privateToUserName within}` is not the one that the page defines."
  let isNamed := name == other
  let some meant := both.page[name]?
    | -- A library's, and so must the text's be.
      if both.base.contains name && isNamed then return
      throw <| if isNamed then s!"The program has no `{name}`." else differs
  let some given := both.text.find? other
    | throw <| if isWritten name then s!"The program has no `{privateToUserName name}`." else differs
  -- What the page leaves open is judged on its own.
  if isNamed && meant.value?.any (·.hasSorry) then return
  let values? := match meant, given with
    | .defnInfo a, .defnInfo b => some #[(a.value, b.value)]
    | .opaqueInfo a, .opaqueInfo b => if isNamed then some #[(a.value, b.value)] else none
    -- Two proofs of one statement are the same.
    | .thmInfo _, .thmInfo _ => some #[]
    | .inductInfo a, .inductInfo b =>
      if isNamed && a.ctors == b.ctors && a.numParams == b.numParams then some #[] else none
    | .axiomInfo _, .axiomInfo _ | .ctorInfo _, .ctorInfo _ | .recInfo _, .recInfo _
    | .quotInfo _, .quotInfo _ => if isNamed then some #[] else none
    | _, _ => none
  let some values := values? | throw differs
  unless meant.levelParams.length == given.levelParams.length do throw differs
  for (a, b) in values.push (meant.type, given.type) do
    let some pairs := paired a (withLevels given meant b) | throw differs
    for (a, b) in pairs do both.compare within a b
  if let .inductInfo i := meant then
    for ctor in i.ctors do both.compare within ctor ctor

/-- Why the text's `name` is not the page's; nothing if it is. -/
def Both.why? (both : Both) (name : Name) : Option String :=
  match (both.compare name name name).run' {} with
  | .error why => some why
  | .ok _ => none

/-- The text's own declaration `name`. -/
def Both.own? (both : Both) (name : Name) : Option ConstantInfo :=
  if both.base.contains name then none else both.text.find? name

/-- The axioms that a declaration of the text rests on, also through what it imports. -/
def Both.axioms (both : Both) (name : Name) : CoreM NameSet := do
  let mut found : NameSet := {}
  for used in reached both.own? #[name] do
    match both.own? used with
    | some (.axiomInfo _) => found := found.insert used
    | some _ => pure ()
    | none => found := (← withEnv both.base (collectAxioms used)).foldl (·.insert ·) found
  return found

/-- A type as the page writes it. -/
def Both.written (both : Both) (type : Expr) : CoreM String :=
  withEnv both.shown <| Meta.MetaM.run' do return (← Meta.ppExpr type).pretty

/-- An expression of the page's with what Lean's own names stand for in their place. -/
partial def Both.plain (both : Both) (e : Expr) : Expr :=
  e.replace fun
    | .const name levels =>
      if isWritten name then none else do
        let info ← both.page[name]?
        guard info.hasValue
        return both.plain (info.instantiateValueLevelParams! levels)
    | _ => none

/-- The verdict on the wanted declaration `name`. -/
def Both.judge (both : Both) (allowed : NameSet) (name : Name) (wanted : ConstantInfo) : CoreM Unit := do
  let some given := both.text.find? name
    | say "failed" s!"The program has no `{name}`."
  let type := withLevels given wanted given.type
  let same : ExceptT String (StateM _) Bool := do
    let some pairs := paired wanted.type type | return false
    for (a, b) in pairs do both.compare name a b
    return true
  let hasLevels := given.levelParams.length == wanted.levelParams.length
  unless hasLevels && (same.run' {}) matches .ok true do
    -- Another writing. What it speaks of must be the page's, and not another thing of that name.
    let meant := both.plain wanted.type
    for used in meant.getUsedConstants do
      if let some why := both.why? used then return ← say "failed" why
    unless hasLevels && Kernel.isDefEqGuarded both.text {} type meant do
      say "expected" (← both.written wanted.type)
      say "got" (← both.written given.type)
      return ← say "failed" "Its statement is not the page's"
  let mut others : Array Name := #[]
  for axiom_ in ← both.axioms name do
    if axiom_ == ``sorryAx then return ← say "failed" "Its proof has a gap: it rests on `sorry`."
    -- Of the page's own name, and not another axiom so called.
    unless allowed.contains axiom_ && (both.why? axiom_).isNone do others := others.push axiom_
  unless others.isEmpty do
    let names := ", ".intercalate (others.qsort Name.lt |>.toList.map fun n => s!"`{n}`")
    return ← say "failed" s!"It rests on an axiom that the page does not allow: {names}."
  say "ok"

/-- The first error of a file, with its line. -/
def firstError (messages : MessageLog) : IO (Option String) := do
  for message in messages.toList do
    if message.severity matches .error then
      return s!"line {message.pos.line}: {(← message.data.toString).trimAscii}"
  return none

/-- What `imports` have, with their notation and tactics. -/
def imported (imports : Array Import) : IO Environment := do
  unsafe enableInitializersExecution
  importModules (loadExts := true) imports {}

/-- A file of the page's: its imports, and what follows them. -/
structure Source where
  input : Parser.InputContext
  imports : Array Import
  parser : Parser.ModuleParserState
  wrong : MessageLog

def Source.read (path : String) (name : String) : IO Source := do
  let input := Parser.mkInputContext (← IO.FS.readFile path) name
  let (header, parser, wrong) ← Parser.parseHeader input
  return { input, imports := Elab.headerToImports header, parser, wrong }

/-- Lean's state after a file, which may stand after another one. -/
def Source.elaborate (source : Source) (state : Elab.Command.State) : IO Elab.Command.State :=
  return (← Elab.IO.processCommands source.input source.parser { state with messages := {} }).commandState

/-- Reads the page, and leaves what it declares in the file `out`; or says what is wrong with its tests. -/
def readPage (hidden tests : Source) (out : String) : IO UInt32 := do
  let wrong error := do say "wrong" error; return 2
  if let some error ← firstError tests.wrong then return ← wrong error
  let env ← try imported (hidden.imports ++ tests.imports) catch error =>
    return ← wrong s!"line 1: {error}"
  let before ← hidden.elaborate (Elab.Command.mkState env)
  let after ← tests.elaborate before
  if let some error ← firstError after.messages then return ← wrong error

  -- What a page allows: its hidden lines' axioms, and what `#print axioms` names in its tests.
  let mut allowed := standard.toArray
  for (name, info) in before.env.constants.map₂.toList do
    if info matches .axiomInfo _ then allowed := allowed.push name
  for message in after.messages.toList do
    let words := (← message.data.toString).splitOn "depends on axioms: ["
    if let [_, list] := words then
      for name in (list.replace "]" "").splitOn "," do
        allowed := allowed.push name.trimAscii.toString.toName

  let mut constants := #[]
  let mut asked : Array (Nat × Name) := #[]
  for (name, info) in after.env.constants.map₂.toList do
    constants := constants.push info
    if before.env.contains name then continue
    if (info.value? (allowOpaque := true)).any (·.hasSorry) then
      if let some ranges := declRangeExt.find? (level := .server) after.env name then
        asked := asked.push (ranges.range.pos.line, name)
  let page : Page := { constants, asked := (asked.qsort (·.1 < ·.1)).map (·.2), allowed }
  discard <| unsafe CompactedRegion.save out `page page #[] none
  return 0

/-- Judges the text that Lean made `olean` of, by the page in the file `page`. -/
def judgeText (hidden tests : Source) (page olean : String) : IO Unit := do
  let (page, _) ← unsafe CompactedRegion.read (α := Page) page #[]
  let mut parts := #[System.FilePath.mk olean]
  for level in [OLeanLevel.server, .private] do
    let file := level.adjustFileName olean
    if ← file.pathExists then parts := parts.push file
  let some (data, _) := (← readModuleDataParts parts).back? | throw <| .userError "no module"
  let base ← imported data.imports
  let new := (data.constNames.zip data.constants).foldl (init := {}) fun all (name, info) => all.insert name info
  -- The text's declarations, each through the kernel.
  let text ← try base.toKernelEnv.replay new catch error =>
    return ← say "refused" (toString error)
  let shown ← tests.elaborate (← hidden.elaborate (Elab.Command.mkState base))
  let both : Both := {
    base
    text := .ofKernelEnv text
    page := page.constants.foldl (init := {}) fun all info => all.insert info.name info
    shown := shown.env
  }
  let allowed := page.allowed.foldl (·.insert ·) ({} : NameSet)
  for name in page.asked do
    say "begin" name.toString
    let some info := both.page[name]? | continue
    let context := { fileName := "tests.lean", fileMap := default, options := {} }
    try
      discard <| (both.judge allowed name info).toIO context { env := both.shown }
    catch error => say "failed" (toString error)
  say "end"

def main (args : List String) : IO UInt32 := do
  let task :: hidden :: tests :: page :: more := args | throw <| .userError "judge.lean: too few arguments"
  let hidden ← Source.read hidden "hidden.lean"
  let tests ← Source.read tests "tests.lean"
  match task, more with
  | "page", [] => readPage hidden tests page
  | "text", [olean] => judgeText hidden tests page olean; return 0
  | _, _ => throw <| .userError "judge.lean: `page` or `text`"
