# The Hackage packages ShellCheck needs beyond GHC's own libraries, as cabal's solver chose them
# for GHC 9.10's WebAssembly backend at the index-state 2026-12-18T00:00:00Z (shellcheck.nix says
# how to redo the solve): each package's tarball, and for a package whose .cabal file Hackage had
# revised by then, that revision, which cabal would read from its index. The solver takes each
# package whole, so a few (tasty and what it needs) are only for the benchmarks of vector: they
# are not built.
{
  "Diff-2.0.1".hash = "sha256-Bz/o9NMJTx5J0ymi2v/JKcyDrFUWcxyTtTAXH6/y4PQ=";
  "OneTuple-0.4.3".hash = "sha256-ZD0fSOY0gKxtA6jwq1l21mUnybQrH8qB0b83PRAJnGs=";
  "QuickCheck-2.19.0.0".hash = "sha256-Hu+7X8zrRE6hRroGQHWGqGebdv94qXHMLIiPecKIFq0=";
  "StateVar-1.2.2".hash = "sha256-Xks52jlWVqWYJ7AoBQiq/ccDNXmLUOXW/VJZYCYlGCU=";
  "aeson-2.3.3.0".hash = "sha256-itQsnBD2TVFTSmH+tQIc3WR5mbWny+FPA8W7kfbvg1M=";
  "ansi-terminal-1.1.5".hash = "sha256-nPCDzvLiuoikJfEyyKgr+pMetLDDgjKyAX+PzqLiMHM=";
  "ansi-terminal-types-1.1.3".hash = "sha256-n8nOIVfxiJvZmk0iyfHGRYlZC+D3l8Pv5xyPoXoRpok=";
  "assoc-1.1.1" = {
    hash = "sha256-IxFJt/7wn13ZWvUSKGFeOyltvQ+q3soFPgZEpLE7D/Y=";
    revision = 2;
    revisionHash = "sha256-dmsQQO2lJVv88Q4amFnAbQ7WrQ4qyH7ZFbsDVXTRCuQ=";
  };
  "base-orphans-0.9.4".hash = "sha256-CMwoOjE1D3vSiypdMa9pPuM38lk9PnIimZty3UlUxys=";
  "bifunctors-5.6.3" = {
    hash = "sha256-rXo1fwIvTHgMUFBA1z8cBqT9aXtKC6thI7vXO1XYEVw=";
    revision = 1;
    revisionHash = "sha256-WPHWbbce2d1wZI6soaCYayk1Szpptb/XKc4aiWdmRm4=";
  };
  "character-ps-0.1".hash = "sha256-It5x/eOLI20+kWioMrXh510ftPQChme990eztMjBUpw=";
  "colour-2.3.7".hash = "sha256-HzsQVWdavk4zYoAMyb96ubkt/fIaH2yCslJhEnC+loA=";
  "comonad-5.0.10".hash = "sha256-6XOd8r9ZRJWAYqTqc73jvzXAh5zuCUTt9/Bb6/mT+cE=";
  "contravariant-1.5.6".hash = "sha256-ZfMmA1TuX9Hyx//FTP+Z0it5TCVPBTc0l5rTeCDm7+M=";
  "data-fix-0.3.4" = {
    hash = "sha256-jfBS0YwEernpIAU2qHmbWvOZfr7Luwkac4S2voQWqzc=";
    revision = 2;
    revisionHash = "sha256-IANgxJzIHPi4u99Jr9Su4D//0J0zlbCAp+fGX88B0xM=";
  };
  "distributive-0.6.3".hash = "sha256-rusCiiPbn5sHPiSmvXZrebnVjCtAewa/MylsJ+kmS6o=";
  "dlist-1.0" = {
    hash = "sha256-Fz1jcyi7Fz/MNl8w0p/0qUKSoeDlVYrrPfwR3oFRARU=";
    revision = 2;
    revisionHash = "sha256-hUcnWUxagWqz0Q8VsbxP7a+eP30e9Reiu5AR8puiYdI=";
  };
  "fgl-5.8.3.1".hash = "sha256-AvcThNPyhvhHOljFXtPKBA9NFCykut9cAkqwd7xANi8=";
  "hashable-1.5.1.0".hash = "sha256-7Qt8EM6Syf/kVCDa3DjG0520hv82M/8TVnzJ9195sRI=";
  "indexed-traversable-0.1.5".hash = "sha256-ZCNZfTUorGbFS+qrn1QIQpwKKbjLmMRaFkXyVa73/vA=";
  "indexed-traversable-instances-0.1.2.1".hash =
    "sha256-5p1B8jqVRjwuA67gM3Sk9InHL3vyNb4lFJnEzKlBH+w=";
  "integer-conversion-0.1.1" = {
    hash = "sha256-wYFkoEgHMxD2NT68ZMkDe1KkuCmZY84F4Ce89g4iFVo=";
    revision = 2;
    revisionHash = "sha256-Ej0bCIQE8JdlAMaNgQWXiqLjKQjOVQjjKuvSN/BEfJ8=";
  };
  "integer-logarithms-1.0.5".hash = "sha256-Zt/28fd4/h7GiROf4SXNTmqVZDc0xlHIker6LFBmlFk=";
  "network-uri-2.6.4.2" = {
    hash = "sha256-nBiJcxJuiTJQuIHyDogR3KBsIjwjQCsG96Hy6ZV5cig=";
    revision = 1;
    revisionHash = "sha256-b/+1c3OWK1ZRotuLCvcyCYs78CmnztdqmFVhXeICZYg=";
  };
  "optparse-applicative-0.19.0.0" = {
    hash = "sha256-zxau79ghcwx3OER/p8a3rafKHJzCVADWTvKDKU00WHE=";
    revision = 1;
    revisionHash = "sha256-TB3L2/JJj3zdiIJuh2QD23+NgZMZYgYOxMOlehhsbMM=";
  };
  "prettyprinter-1.7.2".hash = "sha256-8E62/YZVEq2Gctoei/zqHDhFCfwvZixBt6w514mHBu4=";
  "prettyprinter-ansi-terminal-1.1.4".hash = "sha256-kSzTQNXCWDER4urrmqA7h1UcouPdeLv9NGdWufHmyf4=";
  "primitive-0.9.1.0" = {
    hash = "sha256-RLTeQYE8e8Xbilf4fDYSoGm2UIaUYmi6FlCXJS69PXY=";
    revision = 1;
    revisionHash = "sha256-dWsiLHFbxu9bqB+mnNuqIMXFO+tvFvF0uLrMk6bSOfA=";
  };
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
  "transformers-compat-0.8".hash = "sha256-8FwhRe6Nd+13OQjSenfH+L5NlBmvkKdXB2t5nEoZTag=";
  "unbounded-delays-0.1.1.1".hash = "sha256-Wa1+U7/jL/vw5wOzFJDUHRTHDkdF7UnorfWS7WjdYYU=";
  "unordered-containers-0.2.21.1".hash = "sha256-6KwjAgrBTH+H6PbxBP45acItTBjkH19icMhQucA6J5o=";
  "uuid-types-1.0.6.1".hash = "sha256-nwDyeLlxEQS2rMFATZ8NRcEYO0mHz5wHQDvrwFwMMCQ=";
  "vector-0.13.2.0" = {
    hash = "sha256-KPIDx4bL+Kxtw/6jN47DbzQXPVBftKHdYPyEGK2RxCM=";
    revision = 5;
    revisionHash = "sha256-PsEt5YDuMc6sibMU/QC1BX7UAZjAs9np2vpUwZQeaUI=";
  };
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
}
