-- SPDX-License-Identifier: MIT OR Apache-2.0
{-# LANGUAGE GADTs             #-}
{-# LANGUAGE JavaScriptFFI     #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Rzk for the browser: the checker, the diagrams and the language server of the @rzk@
-- library, as one WebAssembly reactor. JavaScript calls four functions (../engine.ts):
--
-- * @check(files)@ checks the files in order, as @rzk typecheck@ does, and returns what it found
--   as JSON. The checker writes its progress and the answers of @#compute@ and @#check@ to
--   standard error while it works.
-- * @draw(files)@ checks them with the library's classic checker, the one that draws, with
--   @"render" = "svg"@ set from the start. Each diagram is written to standard error.
-- * @start()@ starts the language server, and @handleMessage(json)@ gives it a message. Its
--   answers go to the function @rzkPost@ that JavaScript puts beside the instance's exports, so
--   each instance has its own.
--
-- @files@ is a JSON list of @[path, text]@.
module Main (main, check, draw, start, handleMessage) where

import           Colog.Core                   (LogAction (..))
import           Control.Concurrent           (Chan, forkIO, newChan, readChan, writeChan)
import           Control.Monad                (void)
import           Control.Monad.IO.Class       (liftIO)
import           Control.Monad.Reader         (runReaderT)
import           Data.Aeson                   (Result (..), Value, eitherDecodeStrict, encode,
                                               fromJSON, object, (.=))
import qualified Data.ByteString              as BS
import qualified Data.ByteString.Char8        as BC
import qualified Data.ByteString.Lazy         as BL
import           Data.Default.Class           (def)
import qualified Data.Text                    as T
import qualified Data.Text.Encoding           as T
import           GHC.Wasm.Prim                (JSString (..), fromJSString, toJSString)
import           Language.LSP.Server
import           System.IO.Unsafe             (unsafePerformIO)

import qualified Language.Rzk.Syntax          as Rzk
import           Language.Rzk.VSCode.Checker  (defaultEditorChecker)
import qualified Language.Rzk.VSCode.Config   as Config
import           Language.Rzk.VSCode.Env      (rzkEnvWithChecker)
import           Language.Rzk.VSCode.Lsp      (handlers, syncOptions)
import qualified Rzk.Check                    as Check
import           Rzk.Diagnostic
import           Rzk.Parse                    (parseWithDiagnostics)
import qualified Rzk.TypeCheck                as Classic

foreign export javascript "check" check :: JSString -> IO JSString
foreign export javascript "draw" draw :: JSString -> IO JSString
foreign export javascript "start" start :: IO ()
foreign export javascript "handleMessage" handleMessage :: JSString -> IO ()

foreign import javascript unsafe "__exports.rzkPost($1)"
  js_post :: JSString -> IO ()

-- | Unused: a reactor runs no @main@.
main :: IO ()
main = pure ()

-- * The checkers

-- | Holes are collected with their goals, not reported as errors, as with @--allow-holes@.
check :: JSString -> IO JSString
check = checking $ \modules ->
  diagnoseNbE (Check.checkModules Check.defaultOptions { Check.optHoles = Check.HolesDeferred } modules)

draw :: JSString -> IO JSString
draw = checking $ \modules ->
  case Classic.checkedModules modules context of
    Left err -> [diagnoseTypeError Classic.TopDown err]
    Right (Classic.Checked _ _ errors warnings, holes) ->
      map (diagnoseTypeError Classic.TopDown) errors
        <> map diagnoseCheckWarning warnings
        <> map diagnoseHole holes
  where
    context = (Classic.allowHoles Classic.emptyContext)
      { Classic.ctxRenderBackend = Just Classic.RenderSVG }

-- | Parse the files and give them to a checker. The answer is
-- @{ "diagnostics": [...] }@, or @{ "parse": { "file", "message" } }@ for the first file that does
-- not parse.
checking :: ([(FilePath, Rzk.Module)] -> [Diagnostic]) -> JSString -> IO JSString
checking checker input = answer <$> case eitherDecodeStrict (T.encodeUtf8 (T.pack (fromJSString input))) of
  Left err    -> pure (failure "" err)
  Right files -> parseAll files >>= \parsed -> pure $ case parsed of
    Left (path, err) -> failure path (diagnosticMessage err)
    Right modules    -> object ["diagnostics" .= checker modules]
  where
    failure :: FilePath -> String -> Value
    failure path message = object ["parse" .= object ["file" .= path, "message" .= message]]
    answer :: Value -> JSString
    answer = toJSString . T.unpack . T.decodeUtf8 . BL.toStrict . encode

-- | In the words of the language server and of @rzk typecheck@.
parseAll :: [(FilePath, T.Text)] -> IO (Either (FilePath, Diagnostic) [(FilePath, Rzk.Module)])
parseAll [] = pure (Right [])
parseAll ((path, source) : files) = parseWithDiagnostics path source >>= \parsed -> case parsed of
  Left err     -> pure (Left (path, err))
  Right parsed' -> fmap ((path, parsed') :) <$> parseAll files

-- * The language server

-- | The messages from the page, each with the header the server's own transport expects.
inbox :: Chan BS.ByteString
inbox = unsafePerformIO newChan
{-# NOINLINE inbox #-}

handleMessage :: JSString -> IO ()
handleMessage json = writeChan inbox (header <> body)
  where
    body = T.encodeUtf8 (T.pack (fromJSString json))
    header = BC.pack ("Content-Length: " <> show (BS.length body) <> "\r\n\r\n")

-- | Rzk's language server as its own @runLsp@ defines it, reading the inbox in place of standard
-- input.
start :: IO ()
start = do
  env <- rzkEnvWithChecker defaultEditorChecker
  void $ forkIO $ void $ runServerWith quiet quiet (readChan inbox) post ServerDefinition
    { configSection = "rzk"
    , parseConfig = \_ value -> case fromJSON value of
        Error err      -> Left (T.pack err)
        Success config -> Right config
    , onConfigChange = const (pure ())
    , doInitialize = const . pure . Right
    , staticHandlers = const handlers
    , interpretHandler = \context -> Iso (flip runReaderT env . runLspT context) liftIO
    , options = defaultOptions { optTextDocumentSync = Just syncOptions }
    , defaultConfig = def :: Config.ServerConfig
    }
  where
    quiet :: Applicative m => LogAction m a
    quiet = LogAction (const (pure ()))
    post = js_post . toJSString . T.unpack . T.decodeUtf8 . withoutHeader . BL.toStrict
    withoutHeader = BS.drop 4 . snd . BS.breakSubstring "\r\n\r\n"
