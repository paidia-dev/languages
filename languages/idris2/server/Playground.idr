||| The Idris 2 compiler as a language server in a web worker.
|||
||| The page's worker (../compiler.ts) runs this program on Chez Scheme (../page.ss). `serve` binds
||| the function that answers one message, and `reply` gives the answers to the requests that are
||| ours:
|||
|||   playground/load       checks a saved file and opens it
|||   playground/interpret  a line of the REPL, with whether it succeeded
|||   playground/names      the names its imports bring into scope, with their types
|||
||| Any other message is idris2-lsp's (`Server.ProcessMessage`), whose own main module reads
||| standard input and never returns.
module Playground

import Compiler.Common
import Core.Context
import Core.Core
import Core.Binary
import Core.Directory
import Core.InitPrimitives
import Core.Metadata
import Core.UnifyState
import Data.Either
import Data.List
import Data.SortedMap
import Data.SortedSet
import Data.String
import Idris.Doc.String
import Idris.Desugar
import Idris.Env
import Idris.Error
import Idris.ModTree
import Idris.Package
import Idris.Package.Types
import Idris.Pretty
import Idris.Pretty.Render
import Idris.ProcessIdr
import Idris.REPL
import Idris.REPL.Common
import Idris.REPL.Opts
import Idris.Resugar
import Idris.SetOptions
import Idris.Syntax
import Idris.Version
import Language.JSON
import Language.LSP.CodeAction
import Language.LSP.Message
import Language.LSP.Utils
import Libraries.Data.IOArray
import Libraries.Data.NameMap
import Libraries.Data.Version
import Libraries.Data.WithDefault
import Libraries.Utils.Path
import Server.Configuration
import Server.ProcessMessage
import Server.QuickFix
import Server.Response
import Server.Utils
import System
import System.Directory
import System.File

%default covering

%foreign "scheme:(lambda (f) (set-top-level-value! 'idris2-message (lambda (text) ((f text) #f))))"
prim__serve : (String -> PrimIO ()) -> PrimIO ()

%foreign "scheme:(lambda (answer) ((top-level-value 'idris2-reply) answer))"
prim__reply : String -> PrimIO ()

reply : JSON -> JSON -> Core ()
reply id result
    = coreLift $ primIO $ prim__reply $ stringify $ JObject [("id", id), ("result", result)]

||| A state of the compiler.
record Snapshot where
  constructor MkSnapshot
  defs : Defs
  unification : UState
  syntaxes : SyntaxInfo

||| The libraries a module imports, once they are read: for checking the module, and for asking
||| about one that checks.
record Libraries where
  constructor MkLibraries
  imports : List (Bool, ModuleIdent, Namespace)
  id : Integer
  forCheck : Snapshot
  forRepl : Maybe Snapshot

||| What one message leaves for the next.
record Memory where
  constructor MkMemory
  ||| The libraries read last, the newest first.
  libraries : List Libraries
  ||| How often libraries were read.
  count : Integer
  ||| What is left to do before the open module can be asked about.
  opening : Core ()

||| Label of the memory.
data Kept : Type where

parameters {auto conf : Ref LSPConf LSPConfiguration}
           {auto c : Ref Ctxt Defs}
           {auto u : Ref UST UState}
           {auto s : Ref Syn SyntaxInfo}
           {auto m : Ref MD Metadata}
           {auto o : Ref ROpts REPLOpts}
           {auto r : Ref Kept Memory}

  ||| What the REPL prints of a result, or the reason there is none.
  shown : REPLResult -> Core (Either (Doc IdrisAnn) (Doc IdrisAnn))
  shown (REPLError err) = pure $ Left err
  shown (Evaluated x Nothing) = pure $ Right $ prettyBy Syntax x
  shown (Evaluated x (Just y))
      = pure $ Right $ prettyBy Syntax x <++> colon <++> prettyBy Syntax y
  shown (TermChecked x y) = pure $ Right $ prettyBy Syntax x <++> colon <++> prettyBy Syntax y
  shown (Printed doc) = pure $ Right doc
  shown (PrintedDoc doc) = pure $ Right $ unAnnotate doc
  shown (Compiled file) = pure $ Right $ pretty0 file
  shown CompilationFailed = pure $ Left "Compilation failed"
  shown _ = pure $ Left "This is not an expression"

  interpreted : String -> Core JSON
  interpreted line
      = do result <- catch (interpret line >>= shown) (\err => Left <$> perror err)
           (ok, doc) <- pure $ either (False,) (True,) result
           text <- renderWithoutColor doc
           pure $ JObject [("ok", JBoolean ok), ("text", JString text)]

  ||| The names the open module can use of its imports.
  names : Core JSON
  names
      = do defs <- get Ctxt
           let mine = currentNS defs :: nestedNS defs
           let visible = visibleNS (gamma defs)
           entries <- for (keys $ resolvedAs $ gamma defs) $ \name =>
               do let Just (ns, _) = isUN name
                        | Nothing => pure Nothing
                  let False = elem ns mine
                        | True => pure Nothing
                  let True = any (\scope => isParentOf scope ns) visible
                        | False => pure Nothing
                  Just def <- lookupCtxtExact name (gamma defs)
                        | Nothing => pure Nothing
                  let True = collapseDefault (visibility def) /= Private
                        | False => pure Nothing
                  type <- prettyType (const ()) def.type
                  pure $ Just $ JObject
                      [ ("name", JString $ show $ dropNS name)
                      , ("module", JString $ show ns)
                      , ("sort", JString $ sort $ definition def)
                      , ("type", JString $ show type) ]
           pure $ JArray $ catMaybes entries
    where
      sort : Def -> String
      sort (DCon {}) = "constructor"
      sort (TCon {}) = "type"
      sort _ = "function"

  ||| The state of the compiler, with an array of definitions of its own: the compiler writes to
  ||| the one it works with.
  save : Core Snapshot
  save = pure $ MkSnapshot !(get Ctxt) !(get UST) !(get Syn)

  restore : Snapshot -> Core ()
  restore (MkSnapshot defs unification syntaxes)
      = do kept <- get Arr @{defs.gamma.content}
           content <- newRef Arr !(coreLift $ newArrayCopy (max kept) kept)
           directories <- (dirs . options) <$> get Ctxt
           put Ctxt ({ gamma->content := content, options->dirs := directories } defs)
           put UST unification
           put Syn syntaxes

  empty : Core ()
  empty
      = do clearCtxt
           addPrimitives
           lazyActive True
           setUnboundImplicits True
           put UST initUState
           put Syn initSyntax

  ||| Leaves the compiler with a module's imports read as Idris reads them to check it: it checks a
  ||| module that has the imports and nothing else.
  readForCheck : List Import -> Core (List Error)
  readForCheck imports
      = do empty
           put MD (initMetadata (Virtual Interactive))
           Right () <- coreLift $ writeFile file (concatMap line imports)
             | Left err => pure [FileErr file err]
           errors <- process "" "" file (nsAsModuleIdent mainNS)
           update Ctxt { imported := [], importHashes := [], warnings := [] }
           pure errors
    where
      file : String
      file = "imports.idr"
      line : Import -> String
      line i = "import \{if i.reexport then "public " else ""}\{show i.path} as \{show i.nameAs}\n"

  ||| Leaves it with the imports read as Idris reads them for its REPL, with all that they import.
  readForRepl : List Import -> Core ()
  readForRepl imports
      = do empty
           traverse_ addImport imports
           unless (noprelude !getSession) $ readPrelude True
           update Ctxt { imported := [] }

  ||| Opens a module that has been checked, as Idris does for its REPL: with its definitions as they
  ||| were written to its file.
  open' : (file : String) -> ModuleIdent -> List Import -> Libraries -> Core ()
  open' file ident imports libraries
      = do syntaxes <- get Syn
           forRepl <- case libraries.forRepl of
             Just forRepl => pure forRepl
             Nothing => do readForRepl imports
                           forRepl <- save
                           update Kept { libraries $= map (\other =>
                             if other.id == libraries.id then { forRepl := Just forRepl } other else other) }
                           pure forRepl
           restore forRepl
           put Syn syntaxes
           extendSyn forRepl.syntaxes
           put MD (initMetadata (PhysicalIdrSrc ident))
           readAsMain !(getTTCFileName file "ttc")
           readFromTTM !(getTTCFileName file "ttm")

  ||| Checks a file as Idris does for its REPL, with the libraries it imports read only if they are
  ||| none of those read last. Gives the number of the libraries, the warnings and the errors.
  build : (file : String) -> Core (Maybe Integer, List Warning, List Error)
  build file
      = do ident <- ctxtPathToNS file
           ignore $ getBuildMods EmptyFC [] file
           header <- readHeader file ident
           [] <- lefts <$> traverse (\i => nsToPath i.loc i.path) header.imports
             | missing => pure (Nothing, [], missing)
           let imports = map (\i => (i.reexport, i.path, i.nameAs)) header.imports
           kept <- (.libraries) <$> get Kept
           libraries <- case find ((== imports) . (.imports)) kept of
             Just libraries => libraries <$ update Kept
               { libraries := libraries :: filter ((/= libraries.id) . (.id)) kept }
             Nothing => do [] <- readForCheck header.imports
                             | err :: _ => throw err
                           update Kept { count $= (+ 1) }
                           id <- (.count) <$> get Kept
                           let libraries = MkLibraries imports id !save Nothing
                           libraries <$ update Kept { libraries $= (libraries ::) . take 3 }
           restore libraries.forCheck
           put MD (initMetadata (PhysicalIdrSrc ident))
           errors <- process "" "" file ident
           when (isNil errors) $ update Kept { opening := open' file ident header.imports libraries }
           pure (Just libraries.id, reverse !(warnings <$> get Ctxt), errors)

  ||| Checks the file at an address and sends its diagnostics. This is idris2-lsp's `loadURI` with
  ||| `build` in place of Idris's `buildDeps`, and without its list of every name, which only its own
  ||| completion uses.
  load : URI -> Core (Maybe Integer)
  load uri
      = do update LSPConf
             { openFile := Just (uri, 0), dirtyFiles $= delete uri, errorFiles $= delete uri
             , semanticTokensSentFiles $= delete uri, quickfixes := [], cachedActions := empty
             , cachedHovers := empty }
           update ROpts { evalResultName := Nothing }
           resetContext (Virtual Interactive)
           let path = uriPathToSystemPath uri.path
           directories <- (extra_dirs . dirs . options) <$> get Ctxt
           (libraries, found, errors) <- flip catch (\err => pure (Nothing, [], [err])) $
             do Just (folder, _) <- pure $ splitParent path
                  | Nothing => throw (InternalError "No folder")
                ignore $ coreLift $ changeDir folder
                Just file <- findIpkg (Just path)
                  | Nothing => throw (InternalError "No package file")
                Right text <- coreLift $ readFile file
                  | Left err => throw (FileErr file err)
                update LSPConf { virtualDocuments $= insert uri (0, text ++ "\n") }
                setSource text
                build file
           unless (isNil errors) $ update LSPConf { errorFiles $= insert uri }
           traverse_ (findQuickfix Nothing uri) errors
           sendDiagnostics Nothing uri Nothing found errors
           update Ctxt { options->dirs->extra_dirs := directories }
           pure libraries

  ||| Does what `load` left.
  finish : Core ()
  finish
      = do opening <- (.opening) <$> get Kept
           update Kept { opening := pure () }
           opening

  request : (id : JSON) -> (method : JSON) -> (params : Maybe JSON) -> Core ()
  request id (JString "playground/load") (Just uri)
      = do update Kept { opening := pure () }
           libraries <- maybe (pure Nothing) load (fromJSON uri)
           reply id $ maybe JNull (JNumber . cast) libraries
  request id (JString "playground/interpret") (Just (JString line))
      = do finish
           reply id !(interpreted line)
  request id (JString "playground/names") _
      = do finish
           reply id !names
  request id name params
      = do let Just id = fromJSON {a = OneOf [Int, String]} id
                 | Nothing => sendUnknownResponseMessage $ invalidRequest "id"
           let Just method = fromJSON {a = Method Client Request} name
                 | Nothing => sendResponseMessage Initialize $ Failure (extend id) methodNotFound
           let Just params = fromMaybeJSONParameters method params
                 | Nothing => sendResponseMessage method $ Failure (extend id) $ invalidParams "params"
           result <- catch (do finish; handleRequest method params) $ \err =>
               do resetContext (Virtual Interactive)
                  pure $ Left $ internalError $ show err
           sendResponseMessage method $ either (Failure (extend id)) (Success (extend id)) result

  notification : (method : JSON) -> (params : Maybe JSON) -> Core ()
  notification name params
      = do let Just method = fromJSON {a = Method Client Notification} name
                 | Nothing => pure ()
           let Just params = fromMaybeJSONParameters method params
                 | Nothing => pure ()
           catch (handleNotification method params) $ \_ => resetContext (Virtual Interactive)

  message : String -> Core ()
  message text
      = do let Just (JObject fields) = parse text
                 | _ => pure ()
           let Just method = lookup "method" fields
                 | Nothing => pure ()
           let params = lookup "params" fields
           maybe (notification method params) (\id => request id method params) (lookup "id" fields)

||| Sets up the compiler as `idris2` does, then answers messages for as long as the worker lives.
|||
||| The variables of the environment are the worker's: IDRIS2_PREFIX holds the libraries, and
||| IDRIS2_CG names the backend.
start : Core ()
start
    = do defs <- initDefs
         c <- newRef Ctxt defs
         s <- newRef Syn initSyntax
         addPrimitives
         setPrefix $ fromMaybe "/" !(coreLift $ idrisGetEnv "IDRIS2_PREFIX")
         whenJust (getCG (options defs) !(fromMaybe "chez" <$> coreLift (idrisGetEnv "IDRIS2_CG"))) setCG
         addPackageSearchPath !pkgGlobalDirectory
         addPkgDir "prelude" anyBounds
         addPkgDir "base" anyBounds
         addDataDir (prefix_dir (dirs (options !(get Ctxt))) </>
                     ("idris2-" ++ showVersion False version) </> "support")
         conf <- newRef LSPConf defaultConfig
         o <- newRef ROpts (defaultOpts Nothing (IDEMode 0 stdin stdout) [])
         u <- newRef UST initUState
         m <- newRef MD (initMetadata (Virtual Interactive))
         r <- newRef Kept (MkMemory [] 0 (pure ()))
         setColor False
         coreLift $ primIO $ prim__serve $ \text => toPrim $
           coreRun (message text) (die . show) pure

main : IO ()
main = coreRun start (die . show) pure
