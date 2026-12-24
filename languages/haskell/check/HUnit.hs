{-# LANGUAGE FlexibleInstances #-}
{-# LANGUAGE TypeFamilies #-}

-- | The part of HUnit that an exercise needs, under HUnit's names (docs/plan.md L67). Written for this
-- package, whose GHC comes with no test library: nothing of HUnit is in it.
module Test.HUnit
  ( Assertion,
    HUnitFailure (..),
    FailureReason (..),
    assertFailure,
    assertBool,
    assertEqual,
    (@?),
    (@=?),
    (@?=),
    Test (..),
    Testable (..),
    (~:),
    (~?),
    (~=?),
    (~?=),
  )
where

import Control.Exception (Exception, throwIO)

type Assertion = IO ()

newtype HUnitFailure = HUnitFailure FailureReason deriving (Show)

-- | The words of a verdict, or those of the test's author and the two values.
data FailureReason
  = Reason String
  | ExpectedButGot (Maybe String) String String
  deriving (Show)

instance Exception HUnitFailure

assertFailure :: String -> IO a
assertFailure = throwIO . HUnitFailure . Reason

assertBool :: String -> Bool -> Assertion
assertBool _ True = pure ()
assertBool message False = assertFailure message

-- | The message, what is expected, and what came.
assertEqual :: (Eq a, Show a) => String -> a -> a -> Assertion
assertEqual message expected got
  | expected == got = pure ()
  | otherwise =
      throwIO . HUnitFailure $
        ExpectedButGot (if null message then Nothing else Just message) (show expected) (show got)

infix 1 @?, @=?, @?=

(@?) :: Bool -> String -> Assertion
(@?) = flip assertBool

(@=?), (@?=) :: (Eq a, Show a) => a -> a -> Assertion
(@=?) = assertEqual ""
(@?=) = flip (@=?)

data Test
  = TestCase Assertion
  | TestList [Test]
  | TestLabel String Test

class Testable t where
  test :: t -> Test

instance Testable Test where
  test = id

instance (a ~ ()) => Testable (IO a) where
  test = TestCase

instance (Testable t) => Testable [t] where
  test = TestList . map test

infixr 0 ~:

infix 1 ~?, ~=?, ~?=

(~:) :: (Testable t) => String -> t -> Test
label ~: t = TestLabel label (test t)

(~?) :: Bool -> String -> Test
condition ~? message = TestCase (condition @? message)

(~=?), (~?=) :: (Eq a, Show a) => a -> a -> Test
expected ~=? got = TestCase (expected @=? got)
(~?=) = flip (~=?)
