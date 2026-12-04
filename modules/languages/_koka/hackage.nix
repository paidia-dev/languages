# The Hackage packages Koka's language server (koka-lsp-wasm) needs beyond
# GHC's own libraries, as cabal's solver chose them for Koka's commit
# (../koka.nix says how to redo the solve): each package's tarball, and for a
# package whose .cabal file Hackage has revised since its release, the latest
# revision, which cabal would read from its index. Imported by lsp.nix.
{
  "adjunctions-4.4.4".hash = "sha256-IUCNm9PHQzG1V86GKB5ZL1ZGbhnSp+PzfkBlIDpmMUU=";
  "aeson-2.2.5.1".hash = "sha256-6oLWUMC72Id9vxOgO5uq475+1KZfToz+W06stPW+rnU=";
  "ansi-terminal-1.1.5".hash = "sha256-nPCDzvLiuoikJfEyyKgr+pMetLDDgjKyAX+PzqLiMHM=";
  "ansi-terminal-types-1.1.3".hash = "sha256-n8nOIVfxiJvZmk0iyfHGRYlZC+D3l8Pv5xyPoXoRpok=";
  "assoc-1.1.1" = {
    hash = "sha256-IxFJt/7wn13ZWvUSKGFeOyltvQ+q3soFPgZEpLE7D/Y=";
    revision = 2;
    revisionHash = "sha256-dmsQQO2lJVv88Q4amFnAbQ7WrQ4qyH7ZFbsDVXTRCuQ=";
  };
  "async-2.2.6".hash = "sha256-FIVxvBiAAxASQdpsSRMdBzJOY6iO0oOoTe8ulpRZlhk=";
  "attoparsec-0.14.4" = {
    hash = "sha256-PzN/5YYkVl3hJCb2B8I+YMewnIa04638gnyhiMmXnmw=";
    revision = 6;
    revisionHash = "sha256-NRKdCrF0HwAPGn0vyDlUSRnub7uPLW5/CmKcQfkQNfM=";
  };
  "base-orphans-0.9.4".hash = "sha256-CMwoOjE1D3vSiypdMa9pPuM38lk9PnIimZty3UlUxys=";
  "bifunctors-5.6.3" = {
    hash = "sha256-rXo1fwIvTHgMUFBA1z8cBqT9aXtKC6thI7vXO1XYEVw=";
    revision = 1;
    revisionHash = "sha256-WPHWbbce2d1wZI6soaCYayk1Szpptb/XKc4aiWdmRm4=";
  };
  "boring-0.2.2.1" = {
    hash = "sha256-qW7cHYp4LKiIBoqbyXFFLcf77QO5Dl4Ncb1zPFaE5i0=";
    revision = 1;
    revisionHash = "sha256-jHtZrdM91VCWxGKivb90+HSTpdaDV5GJKCSQ+3jF6Ag=";
  };
  "call-stack-0.4.0".hash = "sha256-QwvPijQE9+VTGVc8C4B7E1aUbwyPKJuz2a+yecY2uHs=";
  "character-ps-0.1".hash = "sha256-It5x/eOLI20+kWioMrXh510ftPQChme990eztMjBUpw=";
  "clock-0.8.4".hash = "sha256-aumJiv54il4zTNX61dGKPC6OWfoJqve5V9uzikdn3y4=";
  "co-log-core-0.3.2.7".hash = "sha256-wJq/vOdEONRBjm7R4ncmqmHVopb/bf1C2vwHhLYqgqQ=";
  "colour-2.3.7".hash = "sha256-HzsQVWdavk4zYoAMyb96ubkt/fIaH2yCslJhEnC+loA=";
  "comonad-5.0.10".hash = "sha256-6XOd8r9ZRJWAYqTqc73jvzXAh5zuCUTt9/Bb6/mT+cE=";
  "constraints-0.14.4".hash = "sha256-gIAh4hfDnrSqp2z4Wr9D9OW/Q5YUPYa7InUGjdi7bTk=";
  "contravariant-1.5.6".hash = "sha256-ZfMmA1TuX9Hyx//FTP+Z0it5TCVPBTc0l5rTeCDm7+M=";
  "data-default-0.8.0.2".hash = "sha256-+n1d5wzO9zgafxfNZJSN4cJLYg3hPhzVXDbCaUmHB5k=";
  "data-fix-0.3.4" = {
    hash = "sha256-jfBS0YwEernpIAU2qHmbWvOZfr7Luwkac4S2voQWqzc=";
    revision = 2;
    revisionHash = "sha256-IANgxJzIHPi4u99Jr9Su4D//0J0zlbCAp+fGX88B0xM=";
  };
  "Diff-1.0.2".hash = "sha256-zX4m09Xr9/LBp1Ja6+JR+8v/7ipjYttjS0viO541TYU=";
  "distributive-0.6.3".hash = "sha256-rusCiiPbn5sHPiSmvXZrebnVjCtAewa/MylsJ+kmS6o=";
  "dlist-1.0" = {
    hash = "sha256-Fz1jcyi7Fz/MNl8w0p/0qUKSoeDlVYrrPfwR3oFRARU=";
    revision = 2;
    revisionHash = "sha256-hUcnWUxagWqz0Q8VsbxP7a+eP30e9Reiu5AR8puiYdI=";
  };
  "extra-1.8.1".hash = "sha256-ZqfW1xhkanvagi1nVQ3BhcbiWtH3/s8G/BMuMACYtZg=";
  "FloatingHex-0.5".hash = "sha256-o6N6Dzc6CaEmGVS3N5WacSm3nj6Pd1uYG75Ku4UBaDA=";
  "free-5.2" = {
    hash = "sha256-coZ/fIkXMmN2Vzbo05XpQpHxqupibssdZz1yzpC5T4k=";
    revision = 8;
    revisionHash = "sha256-OcoBZF98Lwj/1kImiRxRS9ySSofaSPgV+f53wuCsEWQ=";
  };
  "generic-lens-2.3.0.0".hash = "sha256-wRbhFatFK5mwuyplWvwsffdjHpU4aY2DbgE3pyyBYTU=";
  "generic-lens-core-2.3.0.0".hash = "sha256-HTEjbQcuQI5Zv6HdiGWSk2Ru44H2OfM7akm85I1SWuA=";
  "hashable-1.5.1.0".hash = "sha256-7Qt8EM6Syf/kVCDa3DjG0520hv82M/8TVnzJ9195sRI=";
  "indexed-profunctors-0.1.1.1".hash = "sha256-Lmm7KQC7flYu///3vPP3La958BMjLOYDJjpXWVQSw5g=";
  "indexed-traversable-0.1.5".hash = "sha256-ZCNZfTUorGbFS+qrn1QIQpwKKbjLmMRaFkXyVa73/vA=";
  "indexed-traversable-instances-0.1.2.1".hash =
    "sha256-5p1B8jqVRjwuA67gM3Sk9InHL3vyNb4lFJnEzKlBH+w=";
  "integer-conversion-0.1.1" = {
    hash = "sha256-wYFkoEgHMxD2NT68ZMkDe1KkuCmZY84F4Ce89g4iFVo=";
    revision = 2;
    revisionHash = "sha256-Ej0bCIQE8JdlAMaNgQWXiqLjKQjOVQjjKuvSN/BEfJ8=";
  };
  "integer-logarithms-1.0.5".hash = "sha256-Zt/28fd4/h7GiROf4SXNTmqVZDc0xlHIker6LFBmlFk=";
  "invariant-0.6.5".hash = "sha256-Ymvex8kl+w8ViW3Md2mSywCl/PmSEVKME+dTXnI5bjo=";
  "kan-extensions-5.2.8".hash = "sha256-922qRKgNQjyEnV+1UuKiCx4vR7Y4yImjTLGlvRqwjSE=";
  "lens-5.3.6".hash = "sha256-00Xc8f2k1KEnuE1CY4ti94PPUnUL2P0UqxY3UQwQI8I=";
  "lens-aeson-1.2.3" = {
    hash = "sha256-e7xq/+JIyE39oTV2Y27LUuV17g55bYwpp2oow61CTAE=";
    revision = 3;
    revisionHash = "sha256-bcRM5Eds0XddPYuWNOB+1sQy9nhXIviXHvJ/pUeFOP8=";
  };
  "mod-0.2.2.0".hash = "sha256-Ccn/R7TioUvK9fbJrN+9neQ/eQGpxAgEYXVVB2z/kSM=";
  "network-uri-2.6.4.2" = {
    hash = "sha256-nBiJcxJuiTJQuIHyDogR3KBsIjwjQCsG96Hy6ZV5cig=";
    revision = 1;
    revisionHash = "sha256-b/+1c3OWK1ZRotuLCvcyCYs78CmnztdqmFVhXeICZYg=";
  };
  "OneTuple-0.4.3".hash = "sha256-ZD0fSOY0gKxtA6jwq1l21mUnybQrH8qB0b83PRAJnGs=";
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
  "prettyprinter-1.7.2".hash = "sha256-8E62/YZVEq2Gctoei/zqHDhFCfwvZixBt6w514mHBu4=";
  "prettyprinter-ansi-terminal-1.1.4".hash = "sha256-kSzTQNXCWDER4urrmqA7h1UcouPdeLv9NGdWufHmyf4=";
  "primitive-0.9.1.0" = {
    hash = "sha256-RLTeQYE8e8Xbilf4fDYSoGm2UIaUYmi6FlCXJS69PXY=";
    revision = 1;
    revisionHash = "sha256-dWsiLHFbxu9bqB+mnNuqIMXFO+tvFvF0uLrMk6bSOfA=";
  };
  "profunctors-5.6.3".hash = "sha256-ucb0JzaNLoEeTEi1kAUhhnJFj9LwCgLL77i+nHUcDvM=";
  "QuickCheck-2.18.0.0".hash = "sha256-/YRirTscO7kEZexYE1bPUhRnPBAV1z8o8uej3xebvFU=";
  "random-1.3.1".hash = "sha256-2ECsg/JlsM+ipnj47HhifrUM+b4vBnxSyKQjnCm3GjU=";
  "reflection-2.1.9" = {
    hash = "sha256-xqfV5BrQ7hoFxmCs9P00sh84Mw7sFl0ka3//s5jln7M=";
    revision = 1;
    revisionHash = "sha256-6vKNyYhHGKMG7R4MIVoks2xouKo75CVhf2bYhtQ/4eA=";
  };
  "row-types-1.0.1.2" = {
    hash = "sha256-DqmGBv5J1pMRgArikgAWLdLdkVCI2hl7i5qf6Bi0bhc=";
    revision = 1;
    revisionHash = "sha256-TUx8uV0Goysoupd4UtUqJrTB9pXvCDpv2HSrbXmTO2Q=";
  };
  "safe-0.3.21" = {
    hash = "sha256-LIH+pCu+eexIh3QEPB7FTzDvugWd+aTzaBzoPYUAfwE=";
    revision = 1;
    revisionHash = "sha256-uSjqFkWHZ4gVWzjOhcfkbRV6G7QdKwX1dwsT1gvGo/c=";
  };
  "safe-exceptions-0.1.7.4" = {
    hash = "sha256-PFHY1QybYP+L+U+UL9kuO+qeYsWvp3jfyfcHt52kHvY=";
    revision = 1;
    revisionHash = "sha256-i7cmG9VL1YrPyxVL5qFh+20NMaGFKq3I6SfSrS12UdE=";
  };
  "scientific-0.3.10.0".hash = "sha256-HQloN7ppDKNxLyQ0cryfuxdXT48p9Mrzkag3OUAckBY=";
  "semialign-1.4".hash = "sha256-D1E4nlevZGBC3OwlEZYGF77ihXIxrCkSKM9O9mIalGQ=";
  "semigroupoids-6.0.2" = {
    hash = "sha256-5IJY5JVCJF72xY1/QZqD0dGrkbAT2Sw7XIx8BI2qoS4=";
    revision = 1;
    revisionHash = "sha256-UsWjRv33Q4Bhj2f/eEmJ75B4SY273/CeTY4v7SAgLiw=";
  };
  "semirings-0.7".hash = "sha256-j8gK4iIZbeLHQm5L4BHR8Lo+5VrF0minBcW+64P+XeY=";
  "some-1.0.6" = {
    hash = "sha256-96YGrV30oHRZmGNk99c562U0lfu+HXFYWC+ymkWEv7k=";
    revision = 3;
    revisionHash = "sha256-Ocx/3bywYZFXdC/3moeUXToMh/KZBeEYXmja4e66LdM=";
  };
  "sorted-list-0.3.1.0".hash = "sha256-tM6jOyU2IXAQ6oAVKXiyAFsLvhqm+yce/HuYhCZ9vLE=";
  "splitmix-0.1.3.2".hash = "sha256-ph1OizD1oWUm19MRcbZ0rnkk0iB/N4Bg0TNjvYeU3ow=";
  "StateVar-1.2.2".hash = "sha256-Xks52jlWVqWYJ7AoBQiq/ccDNXmLUOXW/VJZYCYlGCU=";
  "strict-0.5.1" = {
    hash = "sha256-d3GSgMKoYxLnSCJ7+nMu6q4OffSNV6zDwuW3sHr+L4s=";
    revision = 1;
    revisionHash = "sha256-WMNzt8d0jLtKWmyMFQc/maHBCpqbtolKwz9Dpc25AfI=";
  };
  "tagged-0.8.11".hash = "sha256-sojPZ7zn3yshcX/CVMBd6o64FP7EEFnSY7pdgizYx14=";
  "tasty-1.5.5".hash = "sha256-X8Sam3Ymka+hh8TfDfENyVrxr3EvRV0gA5vGOv3zRyI=";
  "text-iso8601-0.1.1.2".hash = "sha256-3bsTrscKL9VMeiW/heOKRn0NVZmYDSH0kls8cG+Pc5g=";
  "text-rope-0.3".hash = "sha256-v6/uJ7Y4hbGetYEgzJd3HRJ6qLqfFB8DBE0axHZpkzc=";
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
  "transformers-compat-0.8".hash = "sha256-8FwhRe6Nd+13OQjSenfH+L5NlBmvkKdXB2t5nEoZTag=";
  "unbounded-delays-0.1.1.1".hash = "sha256-Wa1+U7/jL/vw5wOzFJDUHRTHDkdF7UnorfWS7WjdYYU=";
  "unliftio-0.2.25.1".hash = "sha256-O/xvjeppZsLAbfg+bT9IG713Ux9YuAScRnOKrZJoM24=";
  "unliftio-core-0.2.1.0" = {
    hash = "sha256-mThMuo1W2dYbheOKMTqT6823i+ZWY2fwkw71gFl/4+M=";
    revision = 4;
    revisionHash = "sha256-9qJzb4WLU5DZOE3KQ9PqTZbpyhchd5F5HKSVG6boByo=";
  };
  "unordered-containers-0.2.21" = {
    hash = "sha256-OyrRUitUbmGWAVMlfR5dI57uxeg9qEfVy02Jalu3+cA=";
    revision = 2;
    revisionHash = "sha256-xd4fszd+08X0zYUadx0azFw30va+8KSZKVwOiFfaVgU=";
  };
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
