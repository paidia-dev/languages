-- | Runs the page's tests (../page-tests.ts), one after the other. What it reports on stderr is as `Report` of
-- languages/checks.ts reads it, each line after MARK, which each check replaces by a word of its own.
{-# LINE 4 "Runner.hs" #-}
module Main (main) where

import Control.Exception
import Control.Exception.Context (displayExceptionContext)
import Control.Monad (forM_)
import Data.Maybe (fromMaybe)
import System.Exit (ExitCode)
import System.IO (hFlush, hPutStrLn, stderr)
import Test.HUnit (FailureReason (..), HUnitFailure (..), Test (..), Testable (..))
import qualified Tests

main :: IO ()
main = do
  forM_ (cases [] (test Tests.tests)) $ \(name, act) -> do
    report "begin" name
    try act >>= either failed (\() -> report "ok" "")
  report "end" ""

-- | The assertions of a test, each with the labels it is under; one without has its place in the list.
cases :: [String] -> Test -> [(String, IO ())]
cases path (TestCase act) = [(if null path then "tests" else foldr1 (\a b -> a ++ " › " ++ b) path, act)]
cases path (TestLabel label t) = cases (path ++ [label]) t
cases path (TestList ts) = concat (zipWith each [1 :: Int ..] ts)
  where
    each _ t@(TestLabel _ _) = cases path t
    each n t = cases (path ++ ["test " ++ show n]) t

failed :: SomeException -> IO ()
failed e
  | Just (HUnitFailure (Reason message)) <- fromException e = report "failed" message
  | Just (HUnitFailure (ExpectedButGot message expected got)) <- fromException e = do
      report "expected" expected
      report "got" got
      report "failed" (fromMaybe "" message)
  | Just code <- fromException e = report "failed" ("The program ended here: " ++ show (code :: ExitCode))
  | Just stop <- fromException e, stop `elem` [UserInterrupt, ThreadKilled] = throwIO stop
  | otherwise = do
      report "at" (displayExceptionContext (someExceptionContext e))
      report "failed" (displayException e)

report :: String -> String -> IO ()
report event text = hPutStrLn stderr ("MARK" ++ event ++ " " ++ concatMap line text) >> hFlush stderr
  where
    line '\\' = "\\\\"
    line '\n' = "\\n"
    line c = [c]
