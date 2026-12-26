{-# LANGUAGE ImportQualifiedPost #-}
{-# LANGUAGE MagicHash #-}
{-# LANGUAGE ScopedTypeVariables #-}
{-# LANGUAGE UnliftedFFITypes #-}

-- | The in-browser driver of the Haskell package: a shared library the
-- worker's linker (dyld.mjs) loads next to the GHC API. It is GHC's
-- `playground001' test (testsuite/tests/ghc-api-browser), with more entry
-- points. `myMain libdir file' starts one GHC session, for which the module is
-- `file', and returns an object of async functions that share it, one call at a
-- time, but for `stop':
--
--   run(ghcArgs, source, argv)             compile the module and run its `main'
--   compile(ghcArgs, source)               compile the module, run nothing
--   hover(ghcArgs, source, line, column)   the type at a position, as markdown
--   define(ghcArgs, source, line, column)  where the module, or one beside it, defines the
--                                          name at a position, as JSON:
--                                          [file, name, line, column]
--   complete(ghcArgs, source, line, column)
--                                          the names in scope at a position, as
--                                          a JSON array of
--                                          { label, kind, detail, after }, where
--                                          `after' holds the qualifiers that the
--                                          name has here, "" for none
--   stop()                                 end the `run' or `compile' under way
--                                          (see `job')
--   tidy()                                 run the finalizers a program left; its
--                                          caller drops what they print
--
-- Lines and columns are 0-based, as in LSP. `ghcArgs' is a space-separated
-- string of GHC flags. GHC's messages leave through its stderr; `run' fails
-- with an exception when the module does not compile, the queries answer
-- "" and "[]".
module Playground
  ( myMain,
  )
where

import Control.Concurrent (forkIO, killThread, mkWeakThreadId, myThreadId, threadDelay)
import Control.Concurrent.MVar (MVar, modifyMVar_, readMVar)
import Control.Exception
  ( AsyncException (UserInterrupt),
    SomeException,
    interruptible,
    mask,
    throwIO,
    throwTo,
    try,
  )
import Control.Monad
import Data.Array (Array)
import Data.Char (isAscii, isControl, ord)
import Data.Coerce
import Data.Foldable (toList)
import Data.IORef
import Data.List (intercalate, nub)
import qualified Data.Map.Strict as M
import Data.Maybe (mapMaybe)
import qualified Data.Set as S
import Foreign.C.Types (CInt (..))
import GHC
import GHC.Conc (ThreadId (..), ThreadStatus (..), listThreads, threadStatus, yield)
import GHC.Core.ConLike (ConLike (..))
import GHC.Driver.Config.Diagnostic
import GHC.Driver.DynFlags (gopt_set)
import GHC.Driver.Errors
import GHC.Driver.Errors.Types
import GHC.Driver.Flags (GeneralFlag (..))
import GHC.Driver.Monad
import GHC.Exts (Addr#, unsafeCoerce#)
import GHC.IO.Handle.Types (Handle (..), Handle__ (..))
import GHC.Iface.Ext.Ast (mkHieFile)
import GHC.Iface.Ext.Types
import GHC.Iface.Ext.Utils
import GHC.Plugins
import GHC.Runtime.Interpreter
import GHC.Tc.Types (TcGblEnv (..))
import GHC.Types.Name.Reader (RdrName (..), globalRdrEnvElts, greName, greRdrNames)
import GHC.Utils.Exception (evaluate)
import GHC.Wasm.Prim
import Numeric (showHex)
import System.Environment qualified as Env
import System.IO (BufferMode (LineBuffering), hFlush, hSetBuffering, stderr, stdin, stdout)
import System.Mem (performMajorGC)
import System.Mem.Weak (Weak, deRefWeak)

newtype JSFunction t = JSFunction JSVal

-- | The object `myMain' returns.
newtype Api = Api JSVal

type RunFunction = JSString -> JSString -> IO ()

-- | GHC's flags, the program, and its arguments, each with a NUL after it.
type ProgramFunction = JSString -> JSString -> JSString -> IO ()

type QueryFunction = JSString -> JSString -> Int -> Int -> IO JSString

-- | The entry point: returns { run, hover, define, complete, compile, stop, tidy }.
myMain :: JSString -> JSString -> IO Api
myMain js_libdir js_file =
  defaultErrorHandler defaultFatalMessager defaultFlushOut $ do
    libdir <- evaluate $ fromJSString js_libdir
    freeJSVal $ coerce js_libdir
    file <- evaluate $ fromJSString js_file
    freeJSVal $ coerce js_file
    -- As on a terminal: a program that prints a line and waits has shown it.
    hSetBuffering stdout LineBuffering
    -- we don't use runGhc since we want to share a session to be
    -- reused.
    session <- Session <$> newIORef undefined
    -- save a fresh default dflags, otherwise user input ghc args are
    -- not properly reset.
    dflags0 <- flip reflectGhc session $ do
      initGhcMonad (Just libdir)
      dflags0 <- getSessionDynFlags
      setSessionDynFlags $
        dflags0
          { ghcMode = CompManager,
            backend = interpreterBackend,
            ghcLink = LinkInMemory,
            -- No "[1 of 2] Compiling Main" between the program's lines.
            verbosity = 0
          }
      getSessionDynFlags
    -- these are always run in a forked thread. which is fine as long as
    -- the session is not reused concurrently, but it's up to the caller
    -- in js to ensure that.
    running <- newIORef Nothing
    run <- toProgram $ runMain running session dflags0 file
    hover <- toQuery $ query session dflags0 file "" hoverAt
    define <- toQuery $ query session dflags0 file "[]" definedAt
    complete <- toQuery $ query session dflags0 file "[]" completeAt
    compile <- toRun $ compileMain running session dflags0 file
    stop <- toAction $ stopJob running
    tidy <- toAction tidyUp
    mkApi run hover define complete compile stop tidy

-- | The thread of the job under way, if one is. Weak: the program must not be
-- kept alive by it, or it never hears that it waits for ever.
type Running = IORef (Maybe (Weak ThreadId))

-- | Does the work of one call, which `stopJob' ends wherever it is. The call
-- is over once no thread that began in it is left, as a program is over when
-- its `main' is: what the handles still hold is written, then they are held, so
-- that nothing is printed after the end, and the threads are killed. The next
-- call finds the handles as this one did.
job :: Running -> IO a -> IO a
job running act = do
  c_home
  known <- threads
  -- It ends with the rest, and holds on to no thread of this job, which it could not hear otherwise.
  others <- evaluate . (`S.delete` known) =<< myThreadId
  _ <- forkIO (hearDeadlocks others)
  renew <- mapM renewal standard
  me <- mkWeakThreadId =<< myThreadId
  r <- mask $ \restore -> do
    writeIORef running (Just me)
    r <- trying (restore act)
    writeIORef running Nothing
    -- A `stop' that came too late waits until this thread can be interrupted.
    _ <- trying (interruptible (pure ()))
    pure r
  flushAll
  let holding (m, new) k = modifyMVar_ m (const (k >> new))
  foldr holding (endThreads known) (zip standard renew)
  either throwIO pure r

-- | A thread that waits for what never comes hears of it (`BlockedIndefinitelyOnMVar',
-- `…OnSTM') from the garbage collection that finds it out of reach. A native
-- runtime collects when all threads wait; this one returns to JavaScript first,
-- so the driver looks ten times a second and collects itself. Where every thread
-- waits for another, soon; where one may still wake the rest (a timer), ever
-- more seldom, as a collection takes a moment.
hearDeadlocks :: S.Set ThreadId -> IO ()
hearDeadlocks others = myThreadId >>= \me -> look (S.insert me others) 1 1
  where
    -- `left' looks until one that may wake the rest delays it no more, of `pause'.
    look :: S.Set ThreadId -> Int -> Int -> IO ()
    look before left pause = do
      threadDelay 100000
      waiting <- waits before
      let soon = not (null waiting) && and waiting && pause - left >= min 8 pause - 1
          due = left <= 1 && or waiting
          next = min 64 (2 * pause)
      if soon || due
        then performMajorGC >> look before next next
        else look before (max 1 (left - 1)) pause
    -- Evaluated at once: a thread that this holds on to is within reach.
    waits before = do
      found <- mapM isWaiting . S.toList . (`S.difference` before) =<< threads
      evaluate (length (filter id found)) >> pure found

-- | What `stdin', `stdout' and `stderr' hold.
standard :: [MVar Handle__]
standard = [m | FileHandle _ m <- [stdin, stdout, stderr]]

-- | What makes a handle again what it is now, open, with its buffering, its
-- encoding and its buffers. The worker never closes the file under it.
renewal :: MVar Handle__ -> IO (IO Handle__)
renewal m = do
  h <- readMVar m
  bytes <- readIORef (haByteBuffer h)
  chars <- readIORef (haCharBuffer h)
  pure $ h <$ (writeIORef (haByteBuffer h) bytes >> writeIORef (haCharBuffer h) chars)

-- | Runs the finalizers of what the last program left, which a garbage
-- collection during a later one would run, and writes what they print. One that
-- takes longer than a tenth of a second is killed.
tidyUp :: IO ()
tidyUp = do
  known <- threads
  performMajorGC
  let finish n = do
        yield
        left <- threads
        unless (n == (0 :: Int) || left `S.isSubsetOf` known) $
          threadDelay 1000 >> finish (n - 1)
  finish 100
  endThreads known
  flushAll

trying :: IO a -> IO (Either SomeException a)
trying = try

flushAll :: IO ()
flushAll = forM_ [stdout, stderr] (trying . hFlush)

-- | Kills the threads that are not `known', and those they start meanwhile,
-- and returns when all are gone.
endThreads :: S.Set ThreadId -> IO ()
endThreads known = do
  left <- (`S.difference` known) <$> threads
  unless (S.null left) $ do
    killers <- mapM (forkIO . kill) (S.toList left)
    gone (S.toList left)
    endThreads (S.union known (S.fromList killers))
  where
    -- Again and again: a handler for every exception takes one, not two.
    kill t = killThread t >> isAlive t >>= flip when (kill t)
    gone ts = do
      yield
      still <- filterM isAlive ts
      unless (null still) $ threadDelay 1000 >> gone still

-- | Raises `UserInterrupt' in the job under way, as Ctrl-C does in a native
-- program. One that is not over a tenth of a second later gets it again and
-- again: it caught it, or its handlers and finalizers take longer.
stopJob :: Running -> IO ()
stopJob running = current >>= mapM_ (\t -> interrupt t >> threadDelay 100000 >> again t)
  where
    current = readIORef running >>= maybe (pure Nothing) deRefWeak
    interrupt t = throwTo t UserInterrupt
    again t = do
      now <- current
      when (now == Just t) $ interrupt t >> again t

-- | The threads that are not over, without the runtime's own. Evaluated at once:
-- whatever holds the whole list keeps every thread there ever was, for the next
-- list has it again.
threads :: IO (S.Set ThreadId)
threads = evaluate . S.fromList =<< filterM isAlive =<< listThreads

isAlive :: ThreadId -> IO Bool
isAlive t@(ThreadId t#) = do
  status <- threadStatus t
  bound <- isBound (unsafeCoerce# t#)
  pure $ status `notElem` [ThreadFinished, ThreadDied] && bound == 0

-- | Whether the runtime waits for a thread itself (./bound.c), as it does for the
-- one that gives the others their turns: killed, that one ends the whole instance.
foreign import ccall unsafe "playground_bound" isBound :: Addr# -> IO CInt

-- | Whether a thread waits for another (./bound.c).
foreign import ccall unsafe "playground_waits" c_waits :: Addr# -> IO CInt

isWaiting :: ThreadId -> IO Bool
isWaiting (ThreadId t#) = (/= 0) <$> c_waits (unsafeCoerce# t#)

-- | Goes back to the directory of the reader's file, which a program may have left.
foreign import ccall unsafe "playground_home" c_home :: IO ()

-- | Reset the session's flags, then apply the caller's.
withArgs :: DynFlags -> String -> Ghc DynFlags
withArgs dflags0 args = do
  setSessionDynFlags dflags0
  logger0 <- getLogger
  (dflags1, _, dynamicFlagWarnings) <-
    parseDynamicFlags logger0 dflags0 $ map noLoc (words args)
  setSessionDynFlags dflags1
  logger1 <- getLogger
  liftIO
    $ printOrThrowDiagnostics
      logger1
      (initPrintConfig dflags1)
      (initDiagOpts dflags1)
    $ GhcDriverMessage
      <$> dynamicFlagWarnings
  pure dflags1

-- | Compile the module and run its `main', whatever the module is called, with the
-- arguments that `getArgs' gives.
runMain :: Running -> Session -> DynFlags -> FilePath -> ProgramFunction
runMain running session dflags0 file js_args js_src js_argv =
  defaultErrorHandler defaultFatalMessager defaultFlushOut $ job running $ do
    args <- evaluate $ fromJSString js_args
    freeJSVal $ coerce js_args
    writeFile file $ fromJSString js_src
    freeJSVal $ coerce js_src
    argv <- evaluate $ endedBy '\0' $ fromJSString js_argv
    _ <- evaluate $ length $ concat argv
    freeJSVal $ coerce js_argv
    -- it's fine to call withCleanupSession since it just cleans up
    -- tmpfs for now. in the future if it does more cleanup that
    -- makes the session state invalid for reuse, just remove it;
    -- everything will be cleaned up anyway when the browser tab is
    -- closed
    flip reflectGhc session $ withCleanupSession $ do
      _ <- withArgs dflags0 args
      setTargets =<< (: []) <$> guessTarget file Nothing Nothing
      r <- load LoadAllTargets
      when (failed r) $ fail "load returned Failed"
      graph <- getModuleGraph
      let modules = [ms_mod ms | ms <- mgModSummaries graph, ml_hs_file (ms_location ms) == Just file]
      setContext (map IIModule modules)
      fhv <- compileExprRemote $ concatMap ((++ ".") . moduleNameString . moduleName) modules ++ "main"
      hsc_env <- getSession
      liftIO $ Env.withProgName file $ Env.withArgs argv $ evalIO (hscInterp hsc_env) fhv

-- | The parts of a text that each end with a character.
endedBy :: Char -> String -> [String]
endedBy end text = case break (== end) text of
  (part, _ : rest) -> part : endedBy end rest
  _ -> []

-- | Compile the module as `ghc -c' does, running nothing: GHC's messages,
-- warnings included, leave through stderr.
compileMain :: Running -> Session -> DynFlags -> FilePath -> RunFunction
compileMain running session dflags0 file js_args js_src =
  defaultErrorHandler defaultFatalMessager defaultFlushOut $ job running $ do
    args <- evaluate $ fromJSString js_args
    freeJSVal $ coerce js_args
    writeFile file $ fromJSString js_src
    freeJSVal $ coerce js_src
    flip reflectGhc session $ withCleanupSession $ do
      _ <- withArgs dflags0 args
      setTargets =<< (: []) <$> guessTarget file Nothing Nothing
      r <- load LoadAllTargets
      when (failed r) $ fail "load returned Failed"

-- | Typecheck the module (type errors deferred, so that a module with one
-- still answers) and ask `k' about it; the answer for a module that does not
-- parse is `none'.
query ::
  Session ->
  DynFlags ->
  FilePath ->
  String ->
  (Int -> Int -> ModSummary -> TypecheckedModule -> Ghc String) ->
  QueryFunction
query session dflags0 file none k js_args js_src line column = do
  c_home
  args <- evaluate $ fromJSString js_args
  freeJSVal $ coerce js_args
  writeFile file $ fromJSString js_src
  freeJSVal $ coerce js_src
  answer <- try $ flip reflectGhc session $ withCleanupSession $ do
    dflags1 <- withArgs dflags0 args
    _ <-
      setSessionDynFlags $
        foldl
          gopt_set
          dflags1
          [Opt_DeferTypeErrors, Opt_DeferTypedHoles, Opt_DeferOutOfScopeVariables]
    setTargets =<< (: []) <$> guessTarget file Nothing Nothing
    r <- load LoadAllTargets
    if failed r
      then pure none
      else do
        graph <- getModuleGraph
        -- Not a module of a file beside it.
        case [ms | ms <- mgModSummaries graph, ml_hs_file (ms_location ms) == Just file] of
          ms : _ -> do
            tm <- typecheckModule =<< parseModule ms
            k line column ms tm
          [] -> pure none
  pure $ toJSString $ either (\(_ :: SomeException) -> none) id answer

-- | The type of the identifier or expression at a position.
hoverAt :: Int -> Int -> ModSummary -> TypecheckedModule -> Ghc String
hoverAt line column ms tm = do
  dflags <- getDynFlags
  case tm_renamed_source tm of
    Nothing -> pure ""
    Just rn -> do
      hf <- mkHieFile ms (fst (tm_internals_ tm)) rn
      let render i = renderHieType dflags (recoverFullType i (hie_types hf))
      pure $ case selectPoint hf (line + 1, column + 1) of
        Nothing -> ""
        Just ast ->
          let infos = M.elems (getSourcedNodeInfo (sourcedNodeInfo ast))
              idents =
                [ occNameString (nameOccName n) ++ " :: " ++ render t
                | (Right n, d) <-
                    M.toList (M.unionsWith (Prelude.<>) (map nodeIdentifiers infos)),
                  Just t <- [identType d],
                  take 1 (occNameString (nameOccName n)) /= "$"
                ]
              exprs = [":: " ++ render t | i <- infos, t <- take 1 (nodeType i)]
              shown = case nub idents of
                [] -> take 1 exprs
                found -> found
           in if null shown
                then ""
                else "```haskell\n" ++ unlines shown ++ "```"

-- | Where the module defines the names at a position, as a JSON array of
-- [name, line, column]. The column is -1 where GHC's place is that of more than
-- the name (a whole `data' declaration, say).
definedAt :: Int -> Int -> ModSummary -> TypecheckedModule -> Ghc String
definedAt line column ms tm = case tm_renamed_source tm of
  Nothing -> pure "[]"
  Just rn -> do
    hf <- mkHieFile ms (fst (tm_internals_ tm)) rn
    let names ast =
          [ n
          | i <- M.elems (getSourcedNodeInfo (sourcedNodeInfo ast)),
            Right n <- M.keys (nodeIdentifiers i)
          ]
        place n s =
          "[" ++ jsonString (unpackFS (srcSpanFile s)) ++ "," ++ jsonString name ++ "," ++ show (srcSpanStartLine s - 1) ++ "," ++ show at ++ "]"
          where
            name = occNameString (nameOccName n)
            alone = srcSpanStartLine s == srcSpanEndLine s && srcSpanEndCol s - srcSpanStartCol s == length name
            at = if alone then srcSpanStartCol s - 1 else -1
        places = nub [place n s | n <- maybe [] names (selectPoint hf (line + 1, column + 1)), RealSrcSpan s _ <- [nameSrcSpan n]]
    pure $ "[" ++ intercalate "," places ++ "]"

-- | The names in scope: the module's top level and imports, and the local
-- binders around the position, as a JSON array.
completeAt :: Int -> Int -> ModSummary -> TypecheckedModule -> Ghc String
completeAt line column ms tm = do
  dflags <- getDynFlags
  let (tcg, _) = tm_internals_ tm
  scoped <- forM (globalRdrEnvElts (tcg_rdr_env tcg)) $ \gre -> do
    let name = greName gre
    thing <- lookupName name
    let after = [case n of Qual m _ -> moduleNameString m; _ -> "" | n <- toList (greRdrNames gre)]
    pure (item (kindOf name thing) (occNameString (nameOccName name)) (detailOf dflags thing) after)
  locals <- case tm_renamed_source tm of
    Nothing -> pure []
    Just rn -> do
      hf <- mkHieFile ms tcg rn
      pure (localBinders dflags hf (line + 1) (column + 1))
  pure $ "[" ++ commaSep (nub (locals ++ scoped)) ++ "]"
  where
    commaSep [] = ""
    commaSep xs = foldr1 (\a b -> a ++ "," ++ b) xs

-- | LSP's CompletionItemKind.
kindOf :: Name -> Maybe TyThing -> Int
kindOf name thing = case thing of
  Just (AnId i)
    | isFunTy (idType i) || isForAllTy (idType i) -> 3
    | otherwise -> 6
  Just (AConLike _) -> 4
  Just (ATyCon tc)
    | isClassTyCon tc -> 7
    | otherwise -> 22
  _ -> if isTcClsNameSpace (occNameSpace (nameOccName name)) then 22 else 6

detailOf :: DynFlags -> Maybe TyThing -> String
detailOf dflags thing = case thing of
  Just (AnId i) -> showSDoc dflags (ppr (idType i))
  Just (AConLike (RealDataCon dc)) -> showSDoc dflags (ppr (dataConWrapperType dc))
  _ -> ""

-- | The binders of local variables (function arguments, `let' and `where'
-- bindings, pattern variables) whose scope contains the position.
localBinders :: DynFlags -> HieFile -> Int -> Int -> [String]
localBinders dflags hf line column =
  [ item 6 (occNameString (nameOccName n)) (maybe "" render (identType d)) [""]
  | ast <- M.elems (getAsts (hie_asts hf)),
    node <- flattenAst ast,
    info <- M.elems (getSourcedNodeInfo (sourcedNodeInfo node)),
    (Right n, d) <- M.toList (nodeIdentifiers info),
    any inScope (S.toList (identInfo d))
  ]
  where
    render i = renderHieType dflags (recoverFullType i (hie_types hf))
    inScope c = case c of
      ValBind _ s _ -> within s
      PatternBind inner outer _ -> within inner || within outer
      _ -> False
    within (LocalScope sp) =
      (srcSpanStartLine sp, srcSpanStartCol sp) <= (line, column)
        && (line, column) <= (srcSpanEndLine sp, srcSpanEndCol sp)
    within _ = False

-- | One completion item, as JSON.
item :: Int -> String -> String -> [String] -> String
item kind label detail after =
  "{\"label\":" ++ jsonString label ++ ",\"kind\":" ++ show kind
    ++ (if null detail then "" else ",\"detail\":" ++ jsonString detail)
    ++ ",\"after\":"
    ++ show after
    ++ "}"

jsonString :: String -> String
jsonString s = "\"" ++ concatMap escape s ++ "\""
  where
    escape c = case c of
      '"' -> "\\\""
      '\\' -> "\\\\"
      '\n' -> "\\n"
      _
        | isControl c || not (isAscii c) -> concatMap unit (utf16 (ord c))
        | otherwise -> [c]
    unit n = "\\u" ++ pad (showHex n "")
    pad h = replicate (4 - length h) '0' ++ h
    -- JSON escapes a code point above U+FFFF as a surrogate pair.
    utf16 n
      | n < 0x10000 = [n]
      | otherwise = let m = n - 0x10000 in [0xD800 + m `div` 0x400, 0xDC00 + m `mod` 0x400]

foreign import javascript "wrapper"
  toProgram ::
    ProgramFunction ->
    IO (JSFunction ProgramFunction)

foreign import javascript "wrapper"
  toRun ::
    RunFunction ->
    IO (JSFunction RunFunction)

foreign import javascript "wrapper"
  toQuery ::
    QueryFunction ->
    IO (JSFunction QueryFunction)

foreign import javascript "wrapper"
  toAction ::
    IO () ->
    IO (JSFunction (IO ()))

foreign import javascript unsafe "({ run: $1, hover: $2, define: $3, complete: $4, compile: $5, stop: $6, tidy: $7 })"
  mkApi ::
    JSFunction ProgramFunction ->
    JSFunction QueryFunction ->
    JSFunction QueryFunction ->
    JSFunction QueryFunction ->
    JSFunction RunFunction ->
    JSFunction (IO ()) ->
    JSFunction (IO ()) ->
    IO Api

foreign export javascript "myMain"
  myMain ::
    JSString ->
    JSString ->
    IO Api
