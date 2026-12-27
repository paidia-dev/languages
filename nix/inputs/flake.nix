# The inputs of the partition `full' (flake.nix): everything that only the
# languages, the development shell and the checks need. A flake that uses
# this one as an input reads these only when it evaluates a language
# (`engines', `packages'), so its own lock stays at three nodes (nixpkgs,
# flake-parts and the framework), and these can move without touching it.
#
# A `follows' in this file can only name another input of this file, so
# `nixpkgs', `flake-parts' and `import-tree' (deduxit follows it) are here
# too. checks.partition-pins keeps this nixpkgs and flake-parts at the
# revisions of the root's. Update with `nix flake update --flake ./nix/inputs',
# and the root with `nix flake update'.
{
  description = "Inputs of the partition `full' of the languages";

  inputs = {
    # The project-hosted channel tarball, as in the root.
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };

    import-tree.url = "github:denful/import-tree";

    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # Koka's compiler and language server. No release carries the in-browser
    # compiler (3.2.9 is the newest release); the `dev' branch does, so
    # koka-dev is a commit of it, named in the URL: moving it is a decision
    # (modules/languages/koka.nix says how), not an update.
    koka-dev = {
      url = "github:koka-lang/koka/2d0d6f485107f4d0ff46e72b03ff3289220a316b";
      flake = false;
    };

    # The packaging of GHC's WebAssembly backend, at the commit Koka's own
    # workflow pins. Its flake would bring a second nixpkgs, so only its
    # package files are used, called with ours.
    ghc-wasm-meta = {
      url = "gitlab:haskell-wasm/ghc-wasm-meta/8079eb96bbc63823d99ad8acaff0765532625474?host=gitlab.haskell.org";
      flake = false;
    };

    # The same at a later commit, for Haskell alone (its GHC 9.14 of 6 December
    # 2026): the languages whose compiler is built with 9.10 or 9.12 gain
    # nothing from building again. A mirror: GHC's own host answers no program.
    ghc-wasm-meta-haskell = {
      url = "github:haskell-wasm/ghc-wasm-meta/f82e579926cf0933eeaa094787b6a7a6cfc3c369";
      flake = false;
    };

    # The sbt builder Effekt's own Nix route uses (effekt-nix's
    # `buildEffektFromSource'): a fixed-output derivation of the build's
    # dependencies, then the build offline. Effekt's compiler for JavaScript
    # is built with it (modules/languages/effekt.nix). Only its builder
    # function is used.
    sbt-derivation = {
      url = "github:zaninime/sbt-derivation";
      flake = false;
    };

    # OxCaml's toolchain (modules/languages/oxcaml.nix). nixpkgs has none of
    # it: OxCaml ships as an opam repository layered over the official one,
    # and tweag's opam-nix runs opam's own solver over both. Each is pinned
    # to the commit the toolchain was built from; moving one is a decision,
    # not an update: it solves again, and every package whose version or
    # definition changed is built again, the compiler too.
    opam-nix = {
      url = "github:tweag/opam-nix/afacdaa239bad57648936ab76c2015bd64d2ef76";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        nixpkgs-llvm17.follows = "nixpkgs";
        nixpkgs-python38.follows = "nixpkgs";
        nixpkgs-python39.follows = "nixpkgs";
        opam-repository.follows = "opam-repository";
      };
    };

    opam-repository = {
      url = "github:ocaml/opam-repository/fc21be1736ddee401a775b775d6af99b33480b96";
      flake = false;
    };

    oxcaml-opam-repository = {
      url = "github:oxcaml/opam-repository/5ff118a6d20fc726ca45ec51f8b2d72428c096dd";
      flake = false;
    };

    # Rust toolchains for WebAssembly: Python's language server, ty, built
    # from Astral's ruff monorepo (modules/languages/python.nix), and the Rust
    # package's rust-analyzer (modules/languages/rust.nix). rust-overlay gives
    # a pinned stable compiler with the wasm32 target and `rust-src' (the
    # standard library's sources, which rust-analyzer reads); nixpkgs' rustc
    # has neither at a fixed version. crane builds a Cargo workspace in two
    # steps, the locked dependencies and then the crate, so that an edit to
    # the crate does not rebuild its dependencies. Neither has a channel
    # tarball; the lock pins both.
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    crane.url = "github:ipetkov/crane";

    # Z3, the solver of the SMT-LIB package (modules/languages/smtlib.nix, L40),
    # built from its source for WebAssembly: a release's archive, which needs
    # no call to GitHub's API. Moving it is a decision, as the package's C++
    # glue uses Z3's own classes.
    z3 = {
      url = "https://github.com/Z3Prover/z3/archive/refs/tags/z3-5.5.0.tar.gz";
      flake = false;
    };

    # MiniZinc, for its package (modules/languages/minizinc.nix, L55), built
    # from its source for WebAssembly, with the two libraries its own build
    # fetches (cmake/targets/libminizinc_parser.cmake: the versions there), and
    # the one of its solvers that nixpkgs has an older release of. Moving
    # MiniZinc is a decision: its `vendor.lock' says which solvers it takes.
    minizinc = {
      url = "https://github.com/MiniZinc/libminizinc/archive/refs/tags/2.11.1.tar.gz";
      flake = false;
    };
    minizinc-tree-sitter = {
      url = "https://github.com/tree-sitter/tree-sitter/archive/refs/tags/v0.26.12.tar.gz";
      flake = false;
    };
    minizinc-tree-feller = {
      url = "https://github.com/Dekker1/tree-feller/archive/refs/tags/v0.1.1.tar.gz";
      flake = false;
    };
    cbc = {
      url = "https://github.com/coin-or/Cbc/archive/refs/tags/releases/2.10.13.tar.gz";
      flake = false;
    };

    # Erlang (modules/languages/erlang.nix) on two virtual machines, each built from
    # source. Popcorn runs OTP's own, the BEAM: its patches and its recipe for
    # Emscripten, at a release, and the OTP release they are for. AtomVM is a small
    # virtual machine for the same bytecode; the commit is of its branch of
    # release 0.7, whose bit strings and `gen' OTP 29 needs.
    popcorn = {
      url = "github:software-mansion/popcorn/v1.0.2";
      flake = false;
    };

    popcorn-otp = {
      url = "github:erlang/otp/OTP-29.0.6";
      flake = false;
    };

    atomvm = {
      url = "github:atomvm/AtomVM/b77156357967e87576598e10edb8c0d8441ed6a2";
      flake = false;
    };

    # deduxit's logic suites, built for WebAssembly (`packages.deduxit-web'),
    # behind the logic packages (modules/languages/logic.nix, D37), at a
    # release tag: the packages move with deduxit's releases. It follows
    # this partition's nixpkgs and Rust inputs, so that one Rust toolchain and one
    # wasm-bindgen serve both; its other inputs (the Rocq library, the model
    # checker) are only evaluated for its own checks.
    deduxit = {
      url = "github:deduxit/deduxit/v0.9.0";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-parts.follows = "flake-parts";
        import-tree.follows = "import-tree";
        devshell.follows = "devshell";
        treefmt-nix.follows = "treefmt-nix";
        rust-overlay.follows = "rust-overlay";
        crane.follows = "crane";
      };
    };
  };

  # Only the inputs are read.
  outputs = _: { };
}
