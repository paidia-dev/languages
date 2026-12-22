-- SPDX-License-Identifier: MIT OR Apache-2.0

-- | nixfmt for the browser: the library of the release behind one function, as a WebAssembly
-- reactor. The worker (../server.ts) writes a document, as UTF-8, at @reserve(length)@ and calls
-- @format(address, length)@. The answer is at the address that gives: how many bytes the text has
-- (4 bytes), whether it was formatted (1 byte), and the text, or why nixfmt refused. @release@ frees
-- it.
module Main (main, reserve, format, release) where

import Data.Text qualified as T
import Data.Text.Foreign qualified as T
import Data.Word (Word32, Word8)
import Foreign.Marshal.Alloc (free, mallocBytes)
import Foreign.Ptr (Ptr, castPtr, plusPtr)
import Foreign.Storable (poke, pokeByteOff)
import Nixfmt (formatVerify)
import Nixfmt.Predoc (layout)

foreign export ccall "reserve" reserve :: Int -> IO (Ptr Word8)

foreign export ccall "format" format :: Ptr Word8 -> Int -> IO (Ptr Word8)

foreign export ccall "release" release :: Ptr Word8 -> IO ()

-- | Unused: a reactor runs no @main@.
main :: IO ()
main = pure ()

reserve :: Int -> IO (Ptr Word8)
reserve = mallocBytes

release :: Ptr Word8 -> IO ()
release = free

-- | As the command @nixfmt@ does it without options: 100 columns, an indentation of 2, and a check
-- that the text still says the same.
format :: Ptr Word8 -> Int -> IO (Ptr Word8)
format at length' = do
  source <- T.fromPtr at (fromIntegral length')
  free at
  let (ok, text) = case formatVerify (layout 100 2 False) "main.nix" source of
        Right formatted -> (1, formatted)
        Left why -> (0, T.pack why)
  answer <- mallocBytes (5 + T.lengthWord8 text)
  poke (castPtr answer) (fromIntegral (T.lengthWord8 text) :: Word32)
  pokeByteOff answer 4 (ok :: Word8)
  T.unsafeCopyToPtr text (answer `plusPtr` 5)
  pure answer
