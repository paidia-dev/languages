# The Hackage packages that nixfmt's library needs beyond GHC's own libraries, as cabal's solver
# chose them for nixfmt 1.5.0 (nixfmt.nix says how to redo the solve): each package's tarball, and
# its latest .cabal revision where Hackage has one.
{
  "ansi-terminal-1.1.5".hash = "sha256-nPCDzvLiuoikJfEyyKgr+pMetLDDgjKyAX+PzqLiMHM=";
  "ansi-terminal-types-1.1.3".hash = "sha256-n8nOIVfxiJvZmk0iyfHGRYlZC+D3l8Pv5xyPoXoRpok=";
  "case-insensitive-1.2.2.0".hash = "sha256-VBJdS/oxmXMHh+BQ3ejuXg4uKKB/Z63K6J9y8/XRMsw=";
  "colour-2.3.7".hash = "sha256-HzsQVWdavk4zYoAMyb96ubkt/fIaH2yCslJhEnC+loA=";
  "hashable-1.5.1.0".hash = "sha256-7Qt8EM6Syf/kVCDa3DjG0520hv82M/8TVnzJ9195sRI=";
  "integer-logarithms-1.0.5".hash = "sha256-Zt/28fd4/h7GiROf4SXNTmqVZDc0xlHIker6LFBmlFk=";
  "megaparsec-9.8.3".hash = "sha256-lDarRff/GGoTMgZBrwI7z6K4TMTM76xeUKeo7jZrz4s=";
  "parser-combinators-1.4.0".hash = "sha256-Qg9Emcle+QaIdp3C4wJbAovht++t0wi1YPGsMJNkNPE=";
  "pretty-simple-4.1.4.0".hash = "sha256-OlGqXJh7unnCvHWxSyiyvLp4YvGBYkMYEUdlEr4trh8=";
  "prettyprinter-1.7.2".hash = "sha256-8E62/YZVEq2Gctoei/zqHDhFCfwvZixBt6w514mHBu4=";
  "prettyprinter-ansi-terminal-1.1.4".hash = "sha256-kSzTQNXCWDER4urrmqA7h1UcouPdeLv9NGdWufHmyf4=";
  "primitive-0.9.1.0" = {
    hash = "sha256-RLTeQYE8e8Xbilf4fDYSoGm2UIaUYmi6FlCXJS69PXY=";
    revision = 1;
    revisionHash = "sha256-dWsiLHFbxu9bqB+mnNuqIMXFO+tvFvF0uLrMk6bSOfA=";
  };
  "scientific-0.3.10.0".hash = "sha256-HQloN7ppDKNxLyQ0cryfuxdXT48p9Mrzkag3OUAckBY=";
}
