# The Hackage packages Agda 2.9.0's `agda' executable needs beyond GHC's own
# libraries, as cabal's solver chose them for GHC 9.10's WebAssembly backend
# at the index-state 2026-12-18T00:00:00Z (../agda.nix says how to redo the
# solve): each package's tarball, and for a package whose .cabal file Hackage
# had revised by then, that revision, which cabal would read from its index.
# Imported by wasm.nix.
{
  "ListLike-4.7.8.4".hash = "sha256-O8flA8IEmQtHz5d7n/pJjFZAhhZfukcAUSr8a148acQ=";
  "OneTuple-0.4.3".hash = "sha256-ZD0fSOY0gKxtA6jwq1l21mUnybQrH8qB0b83PRAJnGs=";
  "QuickCheck-2.19.0.0".hash = "sha256-Hu+7X8zrRE6hRroGQHWGqGebdv94qXHMLIiPecKIFq0=";
  "STMonadTrans-0.4.8.1".hash = "sha256-eygf5kDvmDeG0EV6RGryzR+Wje83uRvhAqJoNh/2qRQ=";
  "StateVar-1.2.2".hash = "sha256-Xks52jlWVqWYJ7AoBQiq/ccDNXmLUOXW/VJZYCYlGCU=";
  "aeson-2.3.3.0".hash = "sha256-itQsnBD2TVFTSmH+tQIc3WR5mbWny+FPA8W7kfbvg1M=";
  "ansi-terminal-1.1.5".hash = "sha256-nPCDzvLiuoikJfEyyKgr+pMetLDDgjKyAX+PzqLiMHM=";
  "ansi-terminal-types-1.1.3".hash = "sha256-n8nOIVfxiJvZmk0iyfHGRYlZC+D3l8Pv5xyPoXoRpok=";
  "ap-normalize-0.1.0.1".hash = "sha256-ggYTsSznWcjIolTHig5MR0ss1M/Qj8DB1NVYTFj/Iog=";
  "assoc-1.1.1" = {
    hash = "sha256-IxFJt/7wn13ZWvUSKGFeOyltvQ+q3soFPgZEpLE7D/Y=";
    revision = 2;
    revisionHash = "sha256-dmsQQO2lJVv88Q4amFnAbQ7WrQ4qyH7ZFbsDVXTRCuQ=";
  };
  "async-2.2.6".hash = "sha256-FIVxvBiAAxASQdpsSRMdBzJOY6iO0oOoTe8ulpRZlhk=";
  "base-orphans-0.9.4".hash = "sha256-CMwoOjE1D3vSiypdMa9pPuM38lk9PnIimZty3UlUxys=";
  "bifunctors-5.6.3" = {
    hash = "sha256-rXo1fwIvTHgMUFBA1z8cBqT9aXtKC6thI7vXO1XYEVw=";
    revision = 1;
    revisionHash = "sha256-WPHWbbce2d1wZI6soaCYayk1Szpptb/XKc4aiWdmRm4=";
  };
  "blaze-builder-0.4.4.1".hash = "sha256-lx02BCisl6+aTlXk8sI2SfbO3Azl1ulNUg5mPzPqURM=";
  "blaze-html-0.9.2.0" = {
    hash = "sha256-ZVQu8592RKPXavyt65dtPjNMaUdRa3MT/LWRZc6hYI8=";
    revision = 1;
    revisionHash = "sha256-hcQvhPTq0sSIRPvghlBprdO7O7MyLThgfpPVUVpMnFg=";
  };
  "blaze-markup-0.8.3.0" = {
    hash = "sha256-hgasi0off48bvAdwsnUum2+IzMn73LszqiBXfQ5ZMOg=";
    revision = 2;
    revisionHash = "sha256-An8hi4HSinwKM7k9RWxOWqktFF6dzuFINPutc6Oa1+Q=";
  };
  "boxes-0.1.5".hash = "sha256-OOF4LopFjzQqCsu3Svj1XLEgdWvDr37nIg2VWBKvVsM=";
  "case-insensitive-1.2.2.0".hash = "sha256-VBJdS/oxmXMHh+BQ3ejuXg4uKKB/Z63K6J9y8/XRMsw=";
  "character-ps-0.1".hash = "sha256-It5x/eOLI20+kWioMrXh510ftPQChme990eztMjBUpw=";
  "colour-2.3.7".hash = "sha256-HzsQVWdavk4zYoAMyb96ubkt/fIaH2yCslJhEnC+loA=";
  "comonad-5.0.10".hash = "sha256-6XOd8r9ZRJWAYqTqc73jvzXAh5zuCUTt9/Bb6/mT+cE=";
  "contravariant-1.5.6".hash = "sha256-ZfMmA1TuX9Hyx//FTP+Z0it5TCVPBTc0l5rTeCDm7+M=";
  "data-default-0.8.0.2".hash = "sha256-+n1d5wzO9zgafxfNZJSN4cJLYg3hPhzVXDbCaUmHB5k=";
  "data-fix-0.3.4" = {
    hash = "sha256-jfBS0YwEernpIAU2qHmbWvOZfr7Luwkac4S2voQWqzc=";
    revision = 2;
    revisionHash = "sha256-IANgxJzIHPi4u99Jr9Su4D//0J0zlbCAp+fGX88B0xM=";
  };
  "data-hash-0.2.0.1".hash = "sha256-kRfdSQE8oo/xiPxxw1law68j1W0wHB85usk9RNjGC74=";
  "distributive-0.6.3".hash = "sha256-rusCiiPbn5sHPiSmvXZrebnVjCtAewa/MylsJ+kmS6o=";
  "dlist-1.0" = {
    hash = "sha256-Fz1jcyi7Fz/MNl8w0p/0qUKSoeDlVYrrPfwR3oFRARU=";
    revision = 2;
    revisionHash = "sha256-hUcnWUxagWqz0Q8VsbxP7a+eP30e9Reiu5AR8puiYdI=";
  };
  "edit-distance-0.2.2.1" = {
    hash = "sha256-PoiF7i9WrU2pQPBDro+YHuL+M2tejkuj90Ns/09SbEo=";
    revision = 1;
    revisionHash = "sha256-TTOknNOD1QrwkPG4iGQtEBFuQ4CfnaYCPZ/G9n0mVu4=";
  };
  "enummapset-0.7.4.0".hash = "sha256-bHRI1vo+iDfRWfDOvFaNPazhHn25RMf5sShRroReqEk=";
  "equivalence-0.4.1.1".hash = "sha256-km3GHckVOqw9r6aXEvDKapZRapQj5Pu4zKMfMywQK/I=";
  "filemanip-0.3.6.3" = {
    hash = "sha256-iDbaF7qq8CyggMmZDs5OCwyNahKPRY+LZP0HsiXKmEY=";
    revision = 1;
    revisionHash = "sha256-Cnkj0XsT9Pa7mWo5Fap5W290Ac5o9lasOOXwBCnGo9A=";
  };
  "fmlist-0.9.5".hash = "sha256-x6GaJzQLbg/XeTRIKYUkTphQhztVrMUdXsct+3VpwAw=";
  "generic-data-1.1.0.2" = {
    hash = "sha256-8n4KKEWXVfbDAeuWYfFSMMzGz5T2mdmq+zTOZZE42rU=";
    revision = 1;
    revisionHash = "sha256-6I5jbHVVpN5Jl2FZjJ7PynL1CJblre/RDWAxcKaMSjg=";
  };
  "generic-deriving-1.14.7".hash = "sha256-yRYgpckVm7163eGDUg6sIsLQb04Hbf/k4LhlAZHl2Mo=";
  "hashable-1.5.1.0".hash = "sha256-7Qt8EM6Syf/kVCDa3DjG0520hv82M/8TVnzJ9195sRI=";
  "indexed-traversable-0.1.5".hash = "sha256-ZCNZfTUorGbFS+qrn1QIQpwKKbjLmMRaFkXyVa73/vA=";
  "indexed-traversable-instances-0.1.2.1".hash =
    "sha256-5p1B8jqVRjwuA67gM3Sk9InHL3vyNb4lFJnEzKlBH+w=";
  "infinite-list-0.1.4".hash = "sha256-00TlA4sd3f0nIzixndpwRWkjysORavOUnixbqaBtAT4=";
  "integer-conversion-0.1.1" = {
    hash = "sha256-wYFkoEgHMxD2NT68ZMkDe1KkuCmZY84F4Ce89g4iFVo=";
    revision = 2;
    revisionHash = "sha256-Ej0bCIQE8JdlAMaNgQWXiqLjKQjOVQjjKuvSN/BEfJ8=";
  };
  "integer-logarithms-1.0.5".hash = "sha256-Zt/28fd4/h7GiROf4SXNTmqVZDc0xlHIker6LFBmlFk=";
  "invariant-0.6.5".hash = "sha256-Ymvex8kl+w8ViW3Md2mSywCl/PmSEVKME+dTXnI5bjo=";
  "monad-control-1.0.3.1".hash = "sha256-rguuoE2ZN173iBQDZxeZlKcXjUAKjODZAmhGVGdycTw=";
  "murmur-hash-0.1.0.11".hash = "sha256-caoXEyv/cYFNZTyu2PnaVcJ+PDQl6020BPpls8opbf4=";
  "network-uri-2.6.4.2" = {
    hash = "sha256-nBiJcxJuiTJQuIHyDogR3KBsIjwjQCsG96Hy6ZV5cig=";
    revision = 1;
    revisionHash = "sha256-b/+1c3OWK1ZRotuLCvcyCYs78CmnztdqmFVhXeICZYg=";
  };
  "nonempty-containers-0.4.0.0" = {
    hash = "sha256-DNFFahlORxtO2h+7jPaYUjMR64DBIeiW94NEOGrqYN8=";
    revision = 1;
    revisionHash = "sha256-WED08mBuZErrARaXc/UuzP6+A3Yq3vbiWgq3ueXocV0=";
  };
  "nonempty-vector-1.0".hash = "sha256-QM5lQoQIDdff/KXqP3eoNOWs78k21SOqsJsM09XdHUA=";
  "optparse-applicative-0.19.0.0" = {
    hash = "sha256-zxau79ghcwx3OER/p8a3rafKHJzCVADWTvKDKU00WHE=";
    revision = 1;
    revisionHash = "sha256-TB3L2/JJj3zdiIJuh2QD23+NgZMZYgYOxMOlehhsbMM=";
  };
  "parallel-3.3.0.0" = {
    hash = "sha256-R8Ied42Ojr9leqcv0w4YnnH/3bGIZg6dCcqQYtdUF5E=";
    revision = 1;
    revisionHash = "sha256-ekuC062D449bO+RC7jLJ4XkFupqBM0n6dnB/0Dd+kao=";
  };
  "peano-0.1.1.0".hash = "sha256-k59yjlUHwNFCfvJ66Hg7oIKnmhCDnwie4C1snGv13ig=";
  "pqueue-1.7.0.0".hash = "sha256-I19PRzNNk0ChdVOFGg4ujtWajqE7W3yoX4SEyjXyzZU=";
  "prettyprinter-1.7.2".hash = "sha256-8E62/YZVEq2Gctoei/zqHDhFCfwvZixBt6w514mHBu4=";
  "prettyprinter-ansi-terminal-1.1.4".hash = "sha256-kSzTQNXCWDER4urrmqA7h1UcouPdeLv9NGdWufHmyf4=";
  "primitive-0.9.1.0" = {
    hash = "sha256-RLTeQYE8e8Xbilf4fDYSoGm2UIaUYmi6FlCXJS69PXY=";
    revision = 1;
    revisionHash = "sha256-dWsiLHFbxu9bqB+mnNuqIMXFO+tvFvF0uLrMk6bSOfA=";
  };
  "process-extras-0.7.4" = {
    hash = "sha256-KT51+EklTODODX+mWWgZF+B6VXxgJQWi+eIHd0Z+mE4=";
    revision = 1;
    revisionHash = "sha256-v1858MQ/1NQTrDjGvSTLTZqQGt89ZGzGc7uNuTYG9NI=";
  };
  "profunctors-5.6.3".hash = "sha256-ucb0JzaNLoEeTEi1kAUhhnJFj9LwCgLL77i+nHUcDvM=";
  "random-1.3.1" = {
    hash = "sha256-2ECsg/JlsM+ipnj47HhifrUM+b4vBnxSyKQjnCm3GjU=";
    revision = 1;
    revisionHash = "sha256-9k0dvghzHRs0+mBNZYH4LTuVC5a+QHuU+1QrFmIAqyg=";
  };
  "regex-base-0.94.0.3".hash = "sha256-6Mot7lmMeQ3RwcQ1m90eSV2biB9aofU5wi8N1VY3R78=";
  "regex-tdfa-1.3.2.7".hash = "sha256-kJtQ0MtwO72PDmJ+2l1xAbz8fDcyBbLhohh+msz5qGI=";
  "scientific-0.3.10.0".hash = "sha256-HQloN7ppDKNxLyQ0cryfuxdXT48p9Mrzkag3OUAckBY=";
  "semialign-1.4".hash = "sha256-D1E4nlevZGBC3OwlEZYGF77ihXIxrCkSKM9O9mIalGQ=";
  "semigroupoids-6.0.2" = {
    hash = "sha256-5IJY5JVCJF72xY1/QZqD0dGrkbAT2Sw7XIx8BI2qoS4=";
    revision = 1;
    revisionHash = "sha256-UsWjRv33Q4Bhj2f/eEmJ75B4SY273/CeTY4v7SAgLiw=";
  };
  "show-combinators-0.2.0.0" = {
    hash = "sha256-yQLbrw6c9wVteG1E+96ieBvGVSQIljkkLCYk2uhBuh0=";
    revision = 2;
    revisionHash = "sha256-XXo2xjg8nv8dwVlw2jIGoFtQwtHpMVWXD/zyQOqlfVg=";
  };
  "split-0.2.5.1".hash = "sha256-GK22D38S0IYBw4LUfCusu9TeS5Iz8JaDiJ0VtktkINY=";
  "splitmix-0.1.3.2".hash = "sha256-ph1OizD1oWUm19MRcbZ0rnkk0iB/N4Bg0TNjvYeU3ow=";
  "strict-0.5.1" = {
    hash = "sha256-d3GSgMKoYxLnSCJ7+nMu6q4OffSNV6zDwuW3sHr+L4s=";
    revision = 1;
    revisionHash = "sha256-WMNzt8d0jLtKWmyMFQc/maHBCpqbtolKwz9Dpc25AfI=";
  };
  "tagged-0.8.11".hash = "sha256-sojPZ7zn3yshcX/CVMBd6o64FP7EEFnSY7pdgizYx14=";
  "tasty-1.5.5".hash = "sha256-X8Sam3Ymka+hh8TfDfENyVrxr3EvRV0gA5vGOv3zRyI=";
  "text-iso8601-0.2.0.0" = {
    hash = "sha256-1ScdBUd72UbWKzGt9Ltus9ljwTWBxn5+V9Livf/L5O4=";
    revision = 1;
    revisionHash = "sha256-3+vi4lzU7pOQaCySCSQsOSgicED4tMencT0v24yIbjM=";
  };
  "text-short-0.1.6.1".hash = "sha256-g2afQCNUJ0+83HUSZEOvczJnuVXkUfcsDG2Gro2odBY=";
  "th-abstraction-0.7.2.0".hash = "sha256-lGZUvNjqLf99AFgGGGGoyJi+mt3yDJLTz6U7Z55zdiI=";
  "th-compat-0.1.7".hash = "sha256-nibxIjDTiuVtz5T4wTl5ncO3N280NNNc50hHoKJP1f8=";
  "these-1.2.1" = {
    hash = "sha256-F9bZMzZe2r+AGhaELBQDvdN8xTAPqi/MqYDezasi5N4=";
    revision = 3;
    revisionHash = "sha256-uhrsmlAusrP5DvJU9CBGijxOW5t+gyTj3ccDUUPJJkA=";
  };
  "time-compat-1.9.9" = {
    hash = "sha256-kPrd7VPPnBWFXuv4CelTavj4XQDjK4L3yLUG0vrffCU=";
    revision = 1;
    revisionHash = "sha256-DCkeDDyH7giyUXEHtikBsQKgQNyGIDtTvfB6lv9WMuA=";
  };
  "transformers-base-0.4.6.1".hash = "sha256-tD3js7nWWNUE6KAwk1ZgLdxTyNrT/bvDNZq8tUObQdg=";
  "transformers-compat-0.7.2".hash = "sha256-tixzBMnzy8lGPQc5qoXLlInyF+oJK51iXUF1FPvMnWo=";
  "unbounded-delays-0.1.1.1".hash = "sha256-Wa1+U7/jL/vw5wOzFJDUHRTHDkdF7UnorfWS7WjdYYU=";
  "unix-compat-0.7.4.1".hash = "sha256-P5YRYkoQDHXmctkA5j/noOWVYVo05mBWYu2v8VHkQFQ=";
  "unordered-containers-0.2.21.1".hash = "sha256-6KwjAgrBTH+H6PbxBP45acItTBjkH19icMhQucA6J5o=";
  "uri-encode-1.5.0.7" = {
    hash = "sha256-x5xiQleDOEGiKJDk0rCrB+S+iOD5lHTTKCI4FcCBQlI=";
    revision = 3;
    revisionHash = "sha256-G0MuT+Q9qAWf6utrTpc8LESB7oaCnVKPK+eKDjZF7AA=";
  };
  "utf8-string-1.0.2".hash = "sha256-7kjeradgA3ByjEFWywAkQd53DQEhrjOmgTmp7ZwZsJo=";
  "uuid-types-1.0.6.1".hash = "sha256-nwDyeLlxEQS2rMFATZ8NRcEYO0mHz5wHQDvrwFwMMCQ=";
  "vector-0.13.2.0" = {
    hash = "sha256-KPIDx4bL+Kxtw/6jN47DbzQXPVBftKHdYPyEGK2RxCM=";
    revision = 5;
    revisionHash = "sha256-PsEt5YDuMc6sibMU/QC1BX7UAZjAs9np2vpUwZQeaUI=";
  };
  "vector-hashtables-0.1.2.2".hash = "sha256-uMlsaj+YvnW7gUIhfQY+O4EzGlxfvYrRc0Ij61mFsmY=";
  "vector-stream-0.1.0.1" = {
    hash = "sha256-0PUHM0vepUMaLwf1Jal/KedlIsMiEPXebVorTx1Cv3w=";
    revision = 4;
    revisionHash = "sha256-SDvm3xPHIWmpF2QFiWZvn+znvqn6E/zUHQUtqzfqKJ4=";
  };
  "witherable-0.5" = {
    hash = "sha256-SENMweRlsTy8ATOpDD7A2CfJO3fOlYB/4KOLZfSRjNE=";
    revision = 2;
    revisionHash = "sha256-pWAEMd9dKX8JjDIsf7wuzoBORK3guyAiqDjeJGBNYnU=";
  };
  "zstd-0.1.4.0".hash = "sha256-1qHu9Nil+O8v84hVLn5FPetRMMaGisIe767rCrTC5Fw=";
}
