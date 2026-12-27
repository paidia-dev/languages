<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/languages-horizontal-dark.svg">
    <img src="docs/logo/languages-horizontal.svg" alt="languages" height="64">
  </picture>
</h1>

The language packages for [Paidia](https://github.com/paidia-dev/paidia),
the framework that runs code playgrounds in the reader's browser: an editor with
language-server support, a Run button and outputs such as a program's output, a tree or a
graph. Each language here is a package the framework serves: a manifest, a TextMate grammar and
workers, built with Nix from the upstream compiler or interpreter.

The framework is documented in its own repository: the protocol, the sandbox, the element, the
hosts; a site's author starts at its `docs/sites.md`. This repository holds the packages, their tests, the flake module that puts them on a
site, and a site of examples.

## Languages

| Language | Runs on | Editor | State |
|---|---|---|---|
| OCaml | wasm_of_ocaml toplevel (js_of_ocaml fallback), with files in memory, Check and QCheck; an `int` has 31 bits (32 in the fallback), so `Int64` for larger numbers | Merlin, with definitions of the program's own names | built (`nix build .#ocaml`: toplevel 2.0 MB (1.1 MB for the fallback) and Merlin 2.6 MB, 4.6 MB in all, 3.7 MB for the fallback) |
| OxCaml | OxCaml 5.4.0-ox9 on a wasm_of_ocaml toplevel (js_of_ocaml fallback), from OxCaml's opam repository, with `Stdlib_stable` and `Stdlib_upstream_compatible`; files and the width of an `int` as OCaml's; `[@zero_alloc]` is not checked | Merlin, with modes, and definitions of the program's own names | built (`nix build .#oxcaml`: 7.4 MB, 6.0 MB for the fallback) |
| Koka | Koka 3.3.0 (`dev` commit `2d0d6f4`; the compiler on GHC's WebAssembly backend, which stays between runs, run as JavaScript; a `compile` output with the compiler's own messages; `fip`/`fbip` warnings; Run refuses programs the JavaScript backend miscompiles, D59) | Koka's language server, rebuilt to need no SharedArrayBuffer | built (`nix build .#koka`: 5.6 MB) |
| Java | OpenJDK 25's own `javac` and TeaVM 0.17.0, in one WebAssembly module (`teavm-javac`, by TeaVM's author): the class files compiled to WebAssembly and run on TeaVM's class library with OpenJDK's collections, without thread pools, virtual threads, the network, `ScopedValue` and stream gatherers; threads take turns, so a loop that waits for another one never ends unless it yields (`Thread.yield()`, `Thread.onSpinWait()`) or sleeps; their bytecode | the same `javac`: errors and warnings as you type; completion of class names, with their import, and of what follows one (`Math.`), but not after a value; no hover | built (`nix build .#java`: 4.3 MB) |
| JavaScript | the browser's own engine: the program imported from a `blob:` URL, with workers of its own (classic, from `blob:` URLs, their console in the output); an error with its calls, properties and causes, as Node.js prints it, and a mark at its line; no DOM, no network and none of Node.js's modules | TypeScript 6.0.3's language service: syntax errors, hover, completion, definitions, references, rename, signature help, inlay hints and formatting | built (`nix build .#javascript`: 1.2 MB) |
| TypeScript | TypeScript 7.1.2's official WebAssembly build: `transpileModule`, then the program runs as JavaScript does, workers included, also with type errors, which only `check` counts, and without the DOM, the network and Node.js's modules; the transpiled JavaScript | the same build as TypeScript's own language server (`tsc --lsp`, on JSPI): strict diagnostics, hover, completion, signature help, inlay hints, rename, references, formatting, code actions; without JSPI, TypeScript's API: diagnostics, completion, hover and inlay hints | built (`nix build .#typescript`: 10 MB, `tsc.wasm` nearly all of it) |
| HTML | the browser: the page drawn as you type, in a frame with no network and no scripts, with the stylesheets and SVG pictures of the files beside it; the tree the browser makes of the text, with what it added, moved, closed or ignored | the errors the HTML standard names, by parse5; what may stand where, missing texts for pictures and labels for fields, by html-validate; its CSS as below; hover, completion, both tags of a pair renamed, formatting, by VS Code's HTML service | built (`nix build .#html`: 0.36 MB) |
| CSS | the browser: the page the rules are for, drawn as you type; its markup is the HTML file beside them, or without one a small page of the usual elements | VS Code's CSS service, and css-tree for values a property does not take: errors with fixes for misspelt names, hover, completion (the markup's classes and ids too), definitions, renaming, formatting | built (`nix build .#css`: 0.2 MB) |
| Effekt | Effekt 0.90.0's compiler (Scala.js), its `js-web` backend | the same compiler: diagnostics with its notes and help, hover with types and documentation (also with type errors), completion read from the sources, definitions of the program's declarations | built (`nix build .#effekt`: 0.7 MB) |
| Python | Pyodide 314.0.8 (CPython 3.14), the standard library with the time zones, without threads, processes, the network and tkinter; Pyodide's own wheels a site names (`libraries`: numpy, Pillow, matplotlib, sympy), installed by `import`, matplotlib's figures as images; in a notebook, a value that has HTML of its own (`_repr_html_`) as that | ty, Astral's type checker, built to WebAssembly, with the packages' stubs and sources: errors, hover, completion, definitions, references, rename, signature help and inlay hints; formatting by Ruff, which that build holds | built (`nix build .#python`: 11 MB; with numpy, Pillow and matplotlib 13 MB more, `.#python-packages`) |
| R | R 4.6.2 from its source, built to WebAssembly by Emscripten and LLVM's Flang with webR's patches, with R's own packages; plots as SVG, with boxes for Chinese, Japanese and Korean text; the packages a site names (`libraries`: ggplot2, dplyr, MASS and the other recommended ones), compiled the same way; the program's syntax tree; no network, no other programs, no help pages | R's own parser: syntax errors with their places; hover from R's help, completion of R's functions, their arguments and the text's names | built (`nix build .#r`: 19 MB; ggplot2 and dplyr 10 MB more, the recommended packages 13 MB, `.#r-packages`) |
| Lua | Lua 5.5 built to WebAssembly (Emscripten, standalone); no files, other programs or network, and no libraries in C | Lua's own parser for diagnostics; hover and completion of the standard library; definitions of the text's functions, fields and variables; bytecode listing | built (`nix build .#lua`: 0.14 MB) |
| Ruby | Ruby 4.1.0, CRuby itself, built to WebAssembly (WASI) with its own port and ruby.wasm's recipe; most of the standard library, minitest; no threads, `Timeout`, processes or network; the program's inferred types, its bytecode and its syntax tree | Ruby's own parser for syntax errors and warnings; hover (signatures, documentation, inferred types) and completion from the tools Ruby ships: TypeProf, RBS and irb's completion; definitions of the program's own names | built (`nix build .#ruby`: 3.1 MB) |
| PHP | PHP 8.6.1's own command line, built to WebAssembly with Emscripten as php.net builds it for its manual, 64-bit integers included; mbstring, iconv, DOM, bcmath, sessions, PDO with SQLite and others; no intl, gd, zlib, sodium, openssl, gmp, curl or mysqli; no network, other programs, threads or fibers; a web page that a program prints is drawn below its text, or alone | PHP's own parser, as `php -l` uses it, at the token it stopped at; hover and completion from PHP's own declarations and the text's, whose definitions it finds | built (`nix build .#php`: 3.5 MB) |
| Prolog | SWI-Prolog 11.0.3, built to WebAssembly from its source with its own Emscripten build: every `?- Goal.` answered as a table, a proof tree on demand, clpfd, CHR, tabling, `library(pcre)` and `library(unicode)` | the same system loads the program: syntax errors, singletons, unknown procedures, hover, completion and definitions | built (`nix build .#prolog`: 2.1 MB) |
| egglog | egglog 3.0.0 with its project's experimental extensions, built to WebAssembly as its web demo is: each command's answer, a verdict for each `check` and `fail`, and the e-graph drawn | egglog's own parser and type checker: errors and warnings as you type; hover with types and egglog's documentation, completion, definitions | built (`nix build .#egglog`: 0.7 MB) |
| C | clang and lld 23.1.8, LLVM's own, built to WebAssembly as YoWASP builds them: the program (C23, wasi-libc; 32-bit, so `long` has 4 bytes) compiled to WebAssembly and run; an overflow, an index outside a declared array, a null pointer, a division by zero or memory freed twice ends it with a message, but not a use after `free`, an index past what `malloc` gave or an uninitialised variable; clang's messages, the WebAssembly, LLVM's IR and the preprocessed source, each an output | LLVM's own clangd, on JSPI: errors and warnings with their notes and quick fixes, hover, completion, signature help, inlay hints, definitions, references, rename, formatting; without JSPI, clang: errors and warnings, quick fixes, hover, completion, signature help | built (`nix build .#c`: 20.2 MB, 6.8 MB of it for the editor) |
| C++ | the same, C++26 with libc++: its checks on, though none finds an iterator that is no longer valid; exceptions, `import std` | the same | built (`nix build .#cpp`: 44.5 MB, of which the compiled module `std` is 22.6 MB) |
| Fortran | Flang, LLVM 23.1.8's own Fortran compiler, built to WebAssembly as the C package's clang is: a program in free form (Fortran 2018 and some of 2023) compiled to WebAssembly and run, with its files in memory; an index outside an array, shapes that do not match, an array that is not allocated or a pointer without a target ends it with a message, but not a variable without a value or an integer that overflows; no coarrays and no derived types with length parameters, which Flang does not compile yet; the syntax tree, Flang's own intermediate code, LLVM's IR and the WebAssembly, each an output | Flang: errors and warnings as you type (a syntax error hides every other, the type errors before it too), hover with declarations, completion, definitions, highlights | built (`nix build .#fortran`: 12.8 MB, the compiler nearly all of it) |
| LLVM IR | LLVM 23.1.8, the same build as C's: the text compiled to WebAssembly with pointers as wide as its own, linked with a C library and run (a text for 64 bits needs Chrome 133, Firefox 134 or Safari 27.3); step by step by LLVM's own interpreter, which stops at most undefined behaviour and has 17 functions of the C library, such as `printf` and `malloc`, without `scanf`; after passes of the reader's choice (`opt`), after a whole optimization, the control flow of each function, and the WebAssembly, each an output | LLVM's own reader, verifier and lint: errors and warnings with quick fixes; hover from LLVM's language reference, completion, definitions, references | built (`nix build .#llvm-ir`: 15.3 MB, 13.9 MB of it the C package's compiler and library, 0.9 MB for the editor) |
| Rust | none: check only (every browser rustc needs threads) | rust-analyzer built to WebAssembly, over the standard library's sources: many mistakes in names, types and traits, but not all: among what is not checked are ownership, borrows and their lifetimes, variables without a value, private names, operators that a type does not have and most of rustc's warnings, so a program without a mark may still not compile; go to definition (also in the standard library), references, rename, signature help, inlay hints; a macro expanded at the cursor; no formatter | built (`nix build .#rust`: 4.5 MB) |
| Go | Go 1.27.5's own compiler and linker, built for its js port, with the whole standard library; goroutines on one thread, where one that computes gives way to no other until it waits; input and arguments; the compiler's assembly and its optimizer's decisions; one file, no network and no modules from it; about 1 GB of memory, perhaps too much for a phone | gopls 0.25.0, Go's language server: errors, `go vet`'s and staticcheck's checks, hover with documentation, completion with imports, signature help, inlay hints, definitions, references, rename, formatting, code actions | built (`nix build .#go`: 53 MB: the editor 16 MB, the run 37 MB, the library's archives most of it; its npm package is 161 MB, which jsDelivr does not serve: a site serves it itself) |
| Zig | Zig 0.17.1's own compiler, built for WASI by Zig's own build: it makes WebAssembly itself, without LLVM. A program in Debug mode with the whole standard library, input and arguments, and files in memory; a panic, and an error that leaves `main`, with the places they came through; `test` blocks as verdicts; the WebAssembly beside the code, and Zig's own forms of a program, ZIR and AIR, each an output; no threads, no network and no C code | ZLS 0.17.1, Zig's language server: errors as you type, those of types from the compiler; hover, completion, signature help, inlay hints, semantic colours, definitions, references, rename, formatting | built (`nix build .#zig`: 5.4 MB, the library 3.4 MB of it) |
| Standard ML | SOSML 1.6.11, an interpreter in JavaScript: each declaration's bindings as a toplevel prints them; an `int` has 31 bits (13! raises `Overflow`); of the Basis library there are `Array`, `Bool`, `Char`, `Int`, `List`, `ListPair`, `Math`, `Option`, `Real`, `String`, `StringCvt`, `TextIO` (without files), `Vector` and `Word`, each without its rarer functions | SOSML's elaboration: errors, types on hover, completion of the Basis library and the program's names, definitions at the top level | built (`nix build .#sml`: 0.08 MB) |
| ARM assembly (A64) | LLVM's assembler, compiled to WebAssembly, and ASim, a simulator made for teaching, in JavaScript: the integer instructions, loads, stores and branches of A64, a console for text and keys, and Linux's calls `read`, `write` and `exit`; after a run the registers and flags, the memory the program wrote, and its first thousand steps, each with what it changed | LLVM's assembler: errors with their places, the machine code beside its lines; hover and completion for instructions, directives, registers and the program's names, definitions | built (`nix build .#arm64`: 1.0 MB) |
| RISC-V assembly | RARS 1.6, a simulator made for teaching, compiled from Java to JavaScript by TeaVM: RV32, or RV64 if the program says so, with multiplication, atomics, floating point and the common bit instructions; its system calls print and read; after a run the registers, the memory the program wrote, and its first thousand steps, each with what it changed | RARS's own assembler: errors with their places, the machine code beside its lines; hover and completion for instructions, directives, registers, system calls and the program's names, definitions | built (`nix build .#riscv`: 0.25 MB) |
| MIPS assembly | MARS 4.5, the simulator RARS was made from, built the same way: MIPS32 with its pseudo-instructions and floating point, with delay slots if the program asks for them | MARS's own assembler, and the same as for RISC-V | built (`nix build .#mips`: 0.21 MB) |
| Gleam | Gleam 1.19.2's own compiler built to WebAssembly, to JavaScript, which runs with `gleam_stdlib` 1.3.2; the compiler's warnings with the run, and a mark where it failed | Gleam's own language server, in the same build: the compiler's errors and warnings with their hints, hover with types and documentation, completion, signature help, definitions, references, rename, formatting, code actions; the generated JavaScript and Erlang | built (`nix build .#gleam`: 1.4 MB) |
| Scala | Scala 3.9.0-RC3's own compiler, built to WebAssembly by Scala.js (EPFL's fork), which links the program with Scala.js to JavaScript: no standard input, and of Java's library the part that Scala.js has (no `java.time`); needs JSPI, and WebKit runs it too slowly (L30); about 1.5 GB of memory, too much for most phones | the same compiler: errors and warnings with their places; completion of class names, with their import, and of what follows one (`List.`), but not after a value; no hover | built (`nix build .#scala`: 34 MB, the compiler's IR and the class path most of it) |
| Dart | Dart 3.14.5's own compiler to WebAssembly, compiled by itself: Dart's 64-bit integers, futures, streams and timers; input and arguments; files in memory; an error with its calls (Safari names no lines). No packages from pub.dev but those a site adds, no Flutter, isolates or network | Dart's own language server: the analyzer's errors and warnings as you type with their quick fixes, hover with documentation, completion, signature help, inlay hints, definitions, references, rename, formatting | built (`nix build .#dart`: 4.8 MB, the editor 2.0 MB, the run 2.7 MB) |
| C# | Roslyn, .NET's own compiler (C# 15), and .NET 11 with its whole class library, on Microsoft's build of the runtime for WebAssembly: tasks and timers take turns on one thread; input and arguments; no `new Thread`, processes or network; the IL of the program as an output | Roslyn's services: errors and warnings with their codes, hover with .NET's documentation, completion, signature help, definitions of the program's own names, formatting | built (`nix build .#csharp`: 15.5 MB) |
| F# | F#'s own compiler (F# 11) and core library on the same .NET, with the same limits; the types it infers and the IL as outputs | the compiler's own service: errors and warnings with their codes, hover with types and documentation, completion, signature help, definitions of the program's own names | built (`nix build .#fsharp`: 15.5 MB) |
| BQN | CBQN 0.12.0, by its own Emscripten target: what a program prints, then the value of its last line; a drawing of how each statement is parsed; no files of the reader's, processes or network. Glyphs are drawn in the reader's fonts | CBQN's own compiler: errors as you type; hover with the help of BQN's project; completion of a glyph by `\` and its key, or by name; formatting that puts the glyph for each `\` and key | built (`nix build .#bqn`: 0.4 MB) |
| Uiua | Uiua 0.19.1's own interpreter, built to WebAssembly as its website's is: what a program prints, then its stack, arrays drawn, an image array as a picture, also by `&ims`; no animations (`&gifs`, `&ap`), files, sound or network. Glyphs are drawn in the reader's fonts | Uiua's own compiler and formatter: errors and advice, hover with its documentation, completion of a glyph by its name, definitions, formatting that turns names into glyphs | built (`nix build .#uiua`: 1.6 MB) |
| Erlang | Erlang/OTP 29: OTP's own compiler, library and virtual machine, the BEAM, built to WebAssembly by Popcorn, where the frame has threads (Chromium today); elsewhere the same compiler and library on AtomVM, which lacks regular expressions, integers of more than 256 bits and some of `ets`, and compiles more slowly; Core Erlang and BEAM assembly | the same compiler: its errors and warnings with their places; hover and completion from OTP's documentation; definitions of the program's functions | built (`nix build .#erlang`: 3.5 MB on the BEAM, 2.6 MB on AtomVM) |
| Elixir | Elixir 1.20's own compiler and library, with Logger and ExUnit, on the BEAM of the Erlang package; only where the frame has threads (Chromium today) or the site isolates its page (every browser); a program's syntax tree | Elixir's parser: errors of syntax as the text changes, the compiler's errors and warnings with a run; hover and completion from Elixir's documentation; definitions of the program's functions; formatting by its formatter | built (`nix build .#elixir`: 4.8 MB) |
| Typst | Typst 0.15.1's compiler, built to WebAssembly; each page as SVG, and the document's text, where a formula is its letters in a row or its `alt`; fonts for the Latin, Greek and Cyrillic scripts, others from the site; Slovak text is not hyphenated (L78); no packages of Typst Universe (L89) | errors and warnings with ranges, hover and completion from Typst's IDE library, definitions of the document's names and labels, the headings as an outline | built (`nix build .#typst`: 7.5 MB, with fonts for text, code and formulas) |
| WebAssembly | the browser's own engine runs a module written in the text format (WebAssembly 3.0): what it prints, then what its functions return as a table; a trap with its instruction; the binary listed byte by byte, linked to the text | wasm-tools 1.264.0, built to WebAssembly: syntax and type errors with their places; hover and completion of every instruction from the standard's index and of the module's names, definitions | built (`nix build .#wat`: 0.32 MB) |
| Nix | Nix 2.36.1's own evaluator, its C++ library built to WebAssembly by Emscripten: the value of the expression, traces, warnings and errors as Nix prints them; the value as JSON, its derivations with their store paths, and the parsed expression, each an output; nixpkgs' `lib` as `<nixpkgs/lib>`, without the packages. Nothing is built or fetched, and there is no Git (L44) | nil, a language server in Rust: syntax errors, unbound names and unused bindings as you type, hover with the documentation of the builtins, completion, definitions, references, rename, code actions; formatting by nixfmt. The names of nixpkgs' `lib` complete, and their hover has the documentation from its sources | built (`nix build .#nix`: 2.2 MB) |
| jq | jq 1.8.2's own command, built to WebAssembly by Emscripten: the code is the filter, the input field holds the JSON, the arguments are jq's options (`-r`, `-s`, `--arg name value`); results coloured as on a terminal | jq's own compiler: errors with their places; hover and completion of its functions, formats and syntax, and of the filter's own functions and variables, definitions | built (`nix build .#jq`: 0.3 MB) |
| Forth | Gforth 1.0.2, the GNU project's Forth, built to WebAssembly by Emscripten: every word set of the Forth 2012 standard, and Gforth's own words, five library files with `require`; what the program prints, then the stacks it leaves as tables; an error with its line, its word and the calls that led there | a scan of the text: undefined words, control words that do not match; hover and completion of 1,200 words, with their stack effects, and of the program's own, definitions | built (`nix build .#forth`: 0.48 MB) |
| x86-64 assembly, NASM or GNU syntax | a program for Linux in Blink, an emulator built to WebAssembly by Emscripten: the instructions up to AVX2, input, output, files in memory; after a run the registers and flags, and the memory the program wrote; a fault with its line and reason | NASM 3.02 itself, or LLVM 23.1's assembler for the GNU syntax (AT&T's or Intel's operands): errors as you type, the machine code beside its lines; hover and completion of 945 instructions, the directives, the registers and the program's names, definitions | built (`nix build .#x86-64`: 0.62 MB; `.#x86-64-gas`: 1.1 MB) |
| Rocq | coq-lsp 0.2.4's WebAssembly build (Rocq 9.1, Stdlib); time limits (`Timeout`) are not kept | the same: it steps through a proof (a sentence on or back, or to the cursor) and marks the lines it is still checking; the goals where it stands or at the cursor, each name in them with its detail from Rocq | built (`nix build .#rocq`: 14.2 MB, and 24.7 MB at the first `Require`) |
| Rocq with MathComp | Rocq 9.3.1 and rocq-lsp, native, on a remote the site operates; the Standard Library and MathComp 2.6.0 | the same: steps, goals and details as the browser's Rocq has them | remote only (`nix build .#rocq-server`, `engines.rocq-server`: the engine's closure 0.8 GiB); no page on the site |
| Lean | Lean 4.37.1's own server (`lake serve`), native, on a remote the site operates (no browser build yet: every one needs threads); Init, Std and Lean | the same: diagnostics, hover, completion and the rest of Lean's LSP; the goals at the cursor from Lean's RPC, each subexpression with its type and docstring; Run gives the messages, and runs `main` with input and arguments, in a process of its own; no Mathlib, unless the site adds it | remote only (`nix build .#lean`, `engines.lean`: the engine's closure 3.6 GiB); no page on the site |
| Haskell | GHC 9.14 on its WebAssembly backend, in the bytecode interpreter; about 1 GB of memory, perhaps too much for a phone | diagnostics, hover (types) and completion (names in scope, with types) and definitions of the module's names from GHC; Hackage packages such as lens and optics, with Template Haskell, and local cabal packages; a Compile output with GHC's own messages | built (`nix build .#haskell`: 53 MB; 64 MB with lens and optics) |
| Agda | Agda 2.9.0, built for WebAssembly as Agda's own workflow builds it, which stays between checks and runs where the browser can suspend it (JSPI), with part of the standard library 2.4.1 (or none) | a hole's goal and context after a check, each name in them with its type and where it is bound; types and diagnostics from Agda itself; no stepping (Agda checks a module whole) | built (`nix build .#agda`: 22.5 MB; 6.4 MB without the library) |
| Rzk | Rzk 0.11.6, a proof assistant for synthetic ∞-categories, its own checker built by GHC's WebAssembly backend: the check with what `#compute` answers, a hole's goal and context, and Rzk's diagrams of what maps from a cube, each an output of its own; one file | Rzk's own language server, in the same build: errors and holes as you type, hover with types, completion, definitions, references, formatting | built (`nix build .#rzk`: 1.9 MB) |
| Twelf | Twelf 1.7.1 with the changes since (its commit `4224d07`), an implementation of the logical framework LF, built to WebAssembly by MLton: the declarations with the types it reconstructed, the answers of queries, and what it proved (modes, worlds, termination, coverage, totality), each an output of its own; one file | Twelf's own check as you type, without its searches: errors with places, hover with types, completion, definitions | built (`nix build .#twelf`: 0.8 MB) |
| Abella | Abella 2.1.0.2, its own prover compiled by wasm_of_ocaml (js_of_ocaml fallback): `Query`'s answers, what `Show` prints, the theorems as a table; the specifications of the page's files and, by name, those of Abella's own examples | the same: it steps through a proof (a command on or back, or to the cursor), with the goals where it stands or at the cursor; the command that fails, hover, completion of names, commands and tactics | built (`nix build .#abella`: 0.19 MB) |
| Elpi | Elpi 4.1.3, a λProlog with constraints: its own web runner, compiled by wasm_of_ocaml (js_of_ocaml fallback): `main`, then every query `% ?- goal.` answered as a table, with the constraints left; reads the page's files, writes none and runs no command | elpi-lsp, Elpi's own language server: syntax, type and determinacy errors, types on hover, definitions; completion of its builtins and the program's names; a program that accumulates a file of the page is checked in full only on Run | built (`nix build .#elpi`: 0.52 MB) |
| Idris 2 | Idris 2 0.8.0's own compiler, on Chez Scheme 10.4.1 built to WebAssembly, with `prelude`, `base`, `contrib` and `linear`; a run compiles `main` to Scheme, as Idris does by default; input and arguments; the generated JavaScript, and the type or value of a selection | idris2-lsp: the compiler's errors and warnings, each hole's goal and context with the detail of each name, hover with documentation, completion, definitions, signature help, semantic colours, code actions for case split and proof search | built (`nix build .#idris2`: 10.8 MB, the libraries 3.7 MB of it) |
| SQL | SQLite 3.55.0, its own WebAssembly build (FTS5, R-tree, exact 64-bit integers), a script run in a fresh in-memory database, each query's result a table; what the sqlite3 program adds, such as `.tables` or `generate_series`, is not here | SQLite's own parser, each error at the token SQLite names, with the schema the script builds for hover, completion and definitions | built (`nix build .#sql`: 0.44 MB) |
| SMT-LIB | Z3 5.5.0, its own CMake build for WebAssembly on one thread: each answer at its command; the model as a table, the unsat core with what it asserts and the proof, each an output of its own; a search past its limits answers `unknown` with the reason | Z3 reads the script as you type and solves nothing: its own syntax and sort errors, each declared name with its sort on hover, completion of commands, options and names, go to definition | built (`nix build .#smtlib`: 3.8 MB) |
| Clingo | clingo 5.8.3 (gringo, clasp and Lua), its own CMake build for WebAssembly on one thread: the command's text; each answer set as a table, the way to an optimum, the statistics and the ground program, each an output of its own; a search that reaches its limit shows the best found | clingo reads the program as you type: its own syntax errors and unsafe variables; hover, completion and definition of the program's predicates and of clingo's directives | built (`nix build .#clingo`: 0.7 MB) |
| MiniZinc | MiniZinc 2.11.1 with Gecode, Chuffed, HiGHS and Cbc inside, from their sources, on one thread: the command's text; each solution as a table, the way to an optimum, the statistics and the flat model, each an output of its own; a search that reaches its limit shows the best found | MiniZinc reads the model as you type: its own syntax and type errors; hover from the standard library's own documentation, completion and definition | built (`nix build .#minizinc`: 4 MB) |
| Logic | deduxit's ordinary-logic suite (Rust, WebAssembly): classical, intuitionistic and minimal, propositional and first-order; proofs as trees and step by step, countermodels, truth tables, tableaux | deduxit's parse errors; hover and completion for connectives and fragments | built (`nix build .#logic`: 2.1 MB) |
| Linear logic | deduxit's linear suite: classical, intuitionistic, affine, Mix, cyclic, Lambek; proofs, proof nets, λ-terms | the same | built (`nix build .#linear-logic`: 2.1 MB) |
| Modal logic | deduxit's modal suite, K to S5: derivations and Kripke countermodels | the same | built (`nix build .#modal-logic`: 2.1 MB) |
| λ-calculus | deduxit's lambda suite: untyped, simply typed and System F terms, reduction, typing derivations, the terms of a type | deduxit's parse and type errors | built (`nix build .#lambda`: 2.1 MB) |
| Calculi | deduxit's calculi given as rule files: natural deduction as trees and Fitch proofs, LK, LJ, LM, LL | deduxit's parse errors | built (`nix build .#calculus`: 2.1 MB) |
| Scheme | Chibi-Scheme 0.12 (R7RS-small and its libraries, and miniKanren as `(faster-minikanren)`) built to WebAssembly: what a program prints as it prints it, the values of its forms, an error with its line and the calls that led there; a program that begins with `import` has only what it imports; a macro expanded at the cursor | read errors and unbound names without running the program, hover and completion for R7RS, definitions at the top level | built (`nix build .#scheme`: 0.6 MB) |
| Common Lisp | Embeddable Common Lisp 26.5.5, built to WebAssembly by its own Emscripten target: the ANSI standard with bignums, ratios, conditions and restarts, CLOS and `loop`; what a program prints and the values of its forms; a macro expanded at the cursor, a function's bytecode; libraries of the site's own. No C compiler, threads, sockets or ASDF, and calls nest less deep than natively (about 11,000, through `mapcar` 1,500) | ECL's own reader and compiler, without running the program: syntax errors, names that nothing defines, wrong numbers of arguments to the standard's functions; hover and completion with ECL's documentation, definitions | built (`nix build .#common-lisp`: 1.3 MB) |
| ClojureScript | ClojureScript 1.12.145's own compiler, which compiles itself, in the browser: the whole language with macros, promises (`^:async`, `await`), `clojure.string`, `set`, `walk`, `edn`, `data`, `zip`, `cljs.test`, `pprint` and `spec`. Not Clojure on the JVM: JavaScript's numbers, characters as strings, no Java classes, threads, agents or refs ([its differences](https://clojurescript.org/about/differences)). A site cannot add libraries | the compiler's errors and warnings as you type, without running the program or its macros; hover and completion with ClojureScript's documentation, definitions | built (`nix build .#clojurescript`: 0.5 MB) |
| Logo | jslogo, Joshua Bell's Logo in JavaScript, which follows UCBLogo: what a program prints, then the turtle's drawing as SVG; procedures and lists run at most 20,000 deep inside each other; no sound, files, mouse or animation | jslogo's own reading of each instruction: unknown names, missing inputs and brackets as you type, without running the program; hover and completion from its guide, definitions | built (`nix build .#logo`: 0.1 MB) |
| Shell | Bashkit 0.25.0, a reimplementation of Bash and the usual text tools (`grep`, `sed`, `awk`, `sort`, `find`, `xargs`, `jq` and more) in Rust, not GNU Bash itself; files in memory, no network; the files a script leaves are shown (L39) | ShellCheck 0.12.0: its findings and its fixes; hover from each command's own help, completion of commands and of the script's functions and variables, and their definitions | built (`nix build .#shell`: 3.4 MB) |

Sizes are what a reader downloads of a whole package, from a host that compresses scripts, WebAssembly
and JSON (brotli); data files are gzip, stored that way. One who only runs programs downloads less: a
language server in a worker of its own comes once they turn to the editor (the framework's D178), and
a file marked lazy comes when a program first needs it (D189): the rest of Go's standard library
(22.0 MB of 53.4 MB), Agda's standard library (16.2 MB, when a text imports from it), Rocq's (24.7 MB, at
the first `Require`), C++'s module `std`
(22.6 MB), Scala's compiler IR (15.4 MB, for a quoted macro), the 64-bit library of LLVM IR (0.5 MB),
Python's time zones (0.2 MB, at `import zoneinfo`), the names of Nix's `lib` (0.1 MB) and of Java's
and Scala's classes (0.02 and 0.06 MB), and, for a site that chose packages, each of Python's wheels
and R's packages. Sizes are the kit's, as stored.

### Input

A run that takes standard input or arguments (`takes`) reads what the page or the reader gives: a page
that sets `inputs` on the playground (or the fence flag `inputs`) shows the fields below the code.
A language that asks takes a line from the reader while the program runs, if the page set no input.
C, C++, Fortran, LLVM IR, Python, Ruby and Zig need a browser that can suspend a program for it (JSPI);
in another a page that shows the input field says that the input must be typed before Run, and one without
it says that the program runs without input.
A program in a language that does not ask reads what was given before Run. With nothing given, BQN,
ClojureScript, Dart, Elpi, Forth, Haskell, Idris 2, JavaScript, Logo, Lua, OCaml, OxCaml, PHP, Prolog, R and
TypeScript say once in the output, at the first read, that the program runs without input.
The run of a language that is not here takes neither yet; `docs/plan.md` L15 says what each needs.

| Language | Standard input | Arguments | Asks |
|---|---|---|---|
| Python | `input()`, `sys.stdin` | `sys.argv` | yes, with JSPI |
| Lua | `io.read` | `arg` | |
| PHP | `STDIN`, `php://stdin` | `$argv` | |
| R | `file("stdin")`, `readline()` | `commandArgs(TRUE)` | |
| Ruby | `gets` | `ARGV` | yes, with JSPI |
| Prolog | `read/1` | the flag `argv` | |
| Elpi | `std_in` | the list of strings `main` takes | |
| Go | `os.Stdin` | `os.Args` | yes |
| Dart | `stdin.readLineSync()` | the `List<String>` argument of `main` | |
| C# | `Console.ReadLine` | `args` | |
| F# | `stdin.ReadLine`, `Console.ReadLine` | the argument of the `[<EntryPoint>]` function | |
| Java | `Scanner`, `IO.readln`, `System.in` | `main`'s `String[]` | yes |
| Scala | | the parameters of a `@main` method, or `main`'s `Array[String]` | |
| BQN | `•GetLine`, `•term` | `•args` | |
| Uiua | `&sc`, `&rs`, `&ru` | `&args` | |
| JavaScript, TypeScript | `prompt()` | `process.argv` | |
| WebAssembly | | a call of an exported function, such as `fib 10` | |
| Nix | the argument named by `--arg-from-stdin` | the options of `nix-instantiate --eval`, such as `--argstr name value` | |
| jq | the JSON it filters | its options | |
| Forth | `KEY`, `ACCEPT` | | |
| Clingo | a second file of facts and rules | its options, such as `0` for all answer sets | |
| MiniZinc | the model's data | its options, such as `--solver chuffed` or `-a` | |
| Idris 2 | `getLine` | `getArgs` | |
| Haskell | `getLine`, `getContents` | `getArgs` | |
| OCaml, OxCaml | `read_line`, `stdin` | `Sys.argv` | |
| Lean | `IO.getStdin` | the `List String` argument of `main` | |
| Scheme | `read-line` | `(command-line)` | |
| Common Lisp | `read-line` | `ext:*unprocessed-ecl-command-args*` | yes |
| ClojureScript | `js/prompt` | `*command-line-args*` | |
| Logo | `readlist`, `readword` | | |
| Erlang | `io:get_line/1` | the argument of `main/1` | yes |
| Elixir | `IO.gets/1` | `System.argv/0` | yes |
| Shell | `read` | `$1`, `$@` | |
| ARM assembly | Linux's `read`, a line; `mrs x0, console`, a key | | yes |
| RISC-V and MIPS assembly | system calls: a number, a character, a line or bytes | their number in `a0`, the address of the list of them in `a1` (`$a0`, `$a1`) | yes |
| C | `scanf`, `fgets` | the `argv` of `main` | yes, with JSPI |
| C++ | `std::cin` | the `argv` of `main` | yes, with JSPI |
| Fortran | `read (*, *)` | `get_command_argument` | yes, with JSPI |
| Zig | `std.Io.File.stdin()` | `init.minimal.args` of `main` | yes, with JSPI |
| x86-64 assembly | the system call `read` | on the stack, the first at `[rsp + 16]` | yes |
| LLVM IR | `@getchar`; compiled also `@scanf` and the others of C | the `argv` of `@main` | yes, with JSPI; the interpreter does not |

### Files beside the code

A page can give a playground files beside the code, which the reader can open there (the framework's
`docs/playgrounds.md`). The runs of these languages and their editors both read them. What is wrong in
such a file is said in the code, where it names the file. A file with the code's own name (`main.py`) is not read. HTML, CSS,
Zig, R, Nix, Shell, Elpi, Abella and Typst read the files too. A playground of any other language is one file.

| Language | What a program does with a file |
|---|---|
| C, C++ | `#include "greet.h"`; in C a `greet.c`, in C++ a `greet.cpp` (`.cc`, `.cxx`) is compiled and linked with the program at a run, and its errors stand in the output; `#embed "stock.txt"` and `fopen("stock.txt")` for any |
| Haskell | `import Shapes.Round` for `Shapes/Round.hs`; `readFile "stock.txt"` for any |
| Java | the classes of a `.java` file, in the unnamed package or, from `shapes/Round.java`, in `package shapes`; `Files.readString(Path.of("stock.txt"))` for any other |
| JavaScript, TypeScript | `import { greet } from "./greet.js"` (in TypeScript also for `greet.ts`), a `.json` file for its value; the name is written out, also in `import(…)`; two files cannot import each other, but for `import(…)` |
| Python | `import greet` for `greet.py`, `import shapes.round` for `shapes/round.py`; `open("stock.csv")` for any |

### A page's tests

An exercise can give tests beside the code (the framework's `docs/playgrounds.md`): Check runs them on what
the reader wrote and gives a verdict for each. Their author writes them as others who write the language
do. A failure says what was expected and what came; a test that raises an error fails, and the others still
run. What a program prints during a check is not shown, and is never taken for a verdict.
`docs/plan.md` L67 says what each cannot do.

| Language | How a test is written |
|---|---|
| Python | a function `test_…` with `assert`, or the methods of a `unittest.TestCase` |
| Go | `func TestX(t *testing.T)`, `func ExampleX()` with `// Output:`, `func FuzzX(f *testing.F)` on the values it adds, in a file of the program's package; `go vet`, which `go test` asks first, does not run |
| Haskell | a list `tests`, in HUnit's notation |
| Java | a method with `@Test`, and JUnit 5's assertions, `@BeforeEach` and its like, `@Nested` |
| JavaScript, TypeScript | `test(name, fn)` of `node:test`, with `node:assert` |
| Ruby | Minitest: `def test_…` in a `Minitest::Test`, or `it` in a `describe` |
| Elixir | ExUnit: `test "…"` in a module with `use ExUnit.Case` |
| Erlang | EUnit: a function `…_test()` with `?assertEqual(Expected, main:f(…))`, or `…_test_()` |
| Prolog | plunit: `test(Name, Answer == Expected) :- …` between `begin_tests` and `end_tests` |
| Scheme | `(test "name" expected expression)` of `(chibi test)` |
| ClojureScript | `(deftest name (is (= expected actual)))` of `cljs.test` |
| Nix | what `lib.runTests` takes: a set with `testX = { expr = …; expected = …; }`, in a file that imports `./main.nix` |
| Gleam | a public function `…_test`, with `assert`, in a module that imports `main` |
| Uiua | a line that asserts, `⍤⤙≍ expected got # its name`, in a `test` block or not |
| OCaml, OxCaml | `Check.equal`, `Check.holds`, and `Check.property` with QCheck |
| Zig | a `test` block, in the code itself |
| ARM assembly (A64), x86-64 assembly (NASM), x86-64 assembly (GNU syntax), RISC-V assembly, MIPS assembly | a line for each thing that the program leaves, in the form below |
| LLVM IR | the same lines, with variables in place of registers and labels |
| Rocq, Rocq with MathComp | `Theorem name : statement. Admitted.`: the reader's theorem of that name must be proved, without `Admitted` or an axiom that the page does not allow; its statement must compute to the page's |
| Lean 4 | `theorem name : statement := sorry`: the reader's theorem of that name must be proved, without `sorry` or an axiom that the page does not allow; a definition that the tests repeat must be written as the reader's is, not only compute to the same |

The assembly languages and LLVM IR share a form of their own. The program runs once, without input, and each line is
a test:

```text
a0 = 9                      # the ninth: a comment behind a line is the test's name
a1 = 0xff                   # also 0b1010, 'c' and -3
fa0 = 0.33                  # a number with a point is compared to the places it has
$f2:8 = 0.25                # a double in MIPS, which fills two registers: 8 bytes
table = 3, 1, 4             # the numbers from a label on, which fill the room up to the next label
bytes:1 = 1, 2, 3           # each of 1 byte (or 2, 4, 8), where they do not fill that room
greeting = "Hello"          # the text at a label, up to its byte 0
output = "9\n"              # all that the program printed; blank space at its end does not count
exit = 0                    # its exit status
```

A register has any of its names; one of whole numbers takes no number with a point. In LLVM IR a line names
a variable, `@total = 9`.

### Sessions

Playgrounds of a page that name one `session` share what they define, as the cells of a notebook do.
The runs of these languages keep one; `/notebook/` on the demo site shows it (`docs/plan.md` L66).

| Language | What a cell leaves for the next | Shown besides what it prints |
|---|---|---|
| Python | names, imports, files in the program's directory, tasks that still run | the value of its last line, and figures |
| OCaml, OxCaml | definitions, the toplevel's directives, files and the channels open on them | the toplevel's answers, as in any run |

## Using it on a site

Two roads lead to the same playgrounds. npm needs Node.js and any web server. Nix also builds a package with a
site's own libraries, or several of one language.

### With npm

Each language that runs in the browser is an npm package, `@paidia/lang-<id>`: `@paidia/lang-python`,
`@paidia/lang-lua`.<!-- unpublished --> They come out with Paidia 1.0.0. **Until then nothing is on npm, and
the road is Nix.**<!-- /unpublished -->

1. In the site's project, install the framework and a language, and write the directory that the site
   serves:

   ```bash
   npm install @paidia/core @paidia/lang-python
   npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

   `public/` stands for what the web server serves, here at `/`. Name every language in the one command.
2. Put a playground on a page:

   ```html
   <script type="module" src="/paidia/element/define.js"></script>
   <paidia-playground language="python">
   print("hello")
   </paidia-playground>
   ```

3. Have the web server send the headers in `public/paidia/headers/`, which has them for nginx, Caddy,
   Apache, Cloudflare and Netlify. The framework's `docs/hosts.md` says how, also for a host that sends
   none.

The framework's `docs/sites.md` goes on from there, and its `docs/cdn.md` says how a page takes the packages from a CDN
with no build. jsDelivr serves all of them but Go, which is over its 150 MiB for a package.
[docs/npm.md](docs/npm.md) has the packages' sizes and versions.

### With Nix

In a flake built with flake-parts, import this flake's module (it imports the framework's) and
choose languages:

```nix
{
  inputs.languages.url = "github:paidia-dev/languages";
  # This flake's nixpkgs, so the language packages come from the binary cache (below).
  inputs.nixpkgs.follows = "languages/nixpkgs";
  outputs = inputs: inputs.flake-parts.lib.mkFlake { inherit inputs; } {
    imports = [ inputs.languages.flakeModules.default ];
    systems = [ "x86_64-linux" ];
    perSystem = { config, ... }: {
      paidia.languages.ocaml.enable = true;
      # Another engine of the same language, with a library of the site's own:
      paidia.languages.ocaml-optics = {
        engine = "ocaml";
        aliases = [ "optics" ];
        libraries = [ config.packages.optics ];
      };
    };
  };
}
```

`packages.playgrounds` is then the directory to serve, as the framework's `docs/building.md`
describes; its `docs/hosts.md` says how each host serves it.

**In the reader's language.** On a page in one of the framework's 27 languages besides English, each
package shows the titles of its tabs and options in that language: "Ausgabe" for "Output" on a German
page. The names of its examples, and what a program or a compiler prints, stay as they are. A site can
say other titles (the framework's `docs/styling.md`, "Titles of tabs, options and examples").

**Binary cache.** The public cache <https://paidia.cachix.org> holds every language's
package and, for most, the compilers that a package with libraries takes. All are built from `main`,
so a site fetches them instead of building compilers for hours. A site hits it when its nixpkgs
follows this flake's (as above) and it adds the cache to its Nix configuration, in its flake or in
CI (`cachix/cachix-action` with `name: paidia`, no token):

```nix
nixConfig = {
  extra-substituters = [ "https://paidia.cachix.org" ];
  extra-trusted-public-keys = [ "paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=" ];
};
```

A site's own libraries, published ones and its own code, are built into the package by the site,
with two arguments, `libraries` and `sources`
([the guide](docs/guide.md#a-sites-own-libraries) has them for each language):

```nix
paidia.languages.lua = { libraries = [ "inspect" ]; sources.greeting = ./greeting; };
```

The site builds such a package, in a minute or two for most languages; for a few it also builds the
compiler ([which, and how long](docs/guide.md#a-sites-own-libraries)).

The module only fills the framework's engine registry (`paidia.engines`) with the engines of this
repository, so every option of `paidia.languages.<name>` is the framework's.

Every language has an engine, `engines.<id> pkgs { … }`, that takes `id`, `name` and `aliases`
(the package under another name, which gives a site several engines of one language) and,
where the language has them, `libraries` and `sources`:

- `engines.ocaml pkgs { libraries = [ … ]; sources = { mine = ./mine; }; }` adds findlib
  libraries and a dune library of the site's own to the toplevel and to Merlin.
- `engines.haskell pkgs { libraries = hs: [ hs.lens ]; sources = { mine = ./mine; }; }` adds
  Hackage packages (at nixpkgs' versions) and local cabal packages. The nearest native
  compiler, with the page's flags and file name, is `passthru.native`.
- `engines.koka pkgs { sources = { my = ./my; }; }` and `engines.effekt` add modules by name, a
  file or a directory each.
- `engines.dart pkgs { libraries = [ … ]; sources = { mine = ./mine; }; }` adds Dart packages,
  published ones or the site's own, to the compiler and the language server.
- `engines.idris2 pkgs { libraries = [ "contrib" … ]; sources = { My = ./My; }; }` adds packages
  of Idris's distribution by name, any other as nixpkgs' `buildIdris` makes it, each with what it
  depends on, and modules of the site's own.
- `engines.csharp pkgs { libraries = [ … ]; sources = { mine = ./mine; }; }`, and `engines.fsharp`
  likewise, add NuGet packages (`.nupkg` files by hash) and the site's own code, an assembly each. A
  package that needs what .NET lacks in a browser stops the build with its name (L53).
- `engines.common-lisp pkgs { sources = { mine = ./mine.lisp; }; }` adds libraries for
  `(require "mine")`, a file each, compiled when the package is built.
- `engines.typst pkgs { extraFonts = [ { package = pkgs.noto-fonts-cjk-sans; files = [ … ]; … } ]; }`
  adds fonts, for a script that the package's own do not have (`modules/languages/typst.nix`).
- The logic packages take a default fragment (`engines.logic pkgs { fragment = "intuitionistic"; }`,
  likewise `linear-logic`, `modal-logic`, `lambda`, `calculus`), which a cell overrides with a
  line `% fragment: minimal`.
- `engines.lean pkgs { }` is native only: a site lists it in its remote's engines
  (`paidia.lib.mkRemoteEngines pkgs [ … ]`, the framework's `docs/remote.md`) and gives its
  playgrounds that remote. A site can add libraries to it
  ([the guide](docs/guide.md#a-sites-own-libraries)).
- `engines.rocq-server pkgs { … }` is native only too: the newest Rocq with MathComp, beside the
  browser's `rocq` or, as `engines.rocq-server pkgs { id = "rocq"; aliases = [ "coq" "v" ]; }`, in
  its place (L46).

The licence texts of what these two run on the server lie in `licenses/` beside the worker
(`nix build .#rocq-server-remote`, `nix build .#lean-remote`), each with where its source is.

`lib.ocamlCheck` is OCaml's `Check` and QCheck as a findlib package.

## Adding a language

`docs/guide.md` is the route: the framework's guide, then what a language in this repository
touches. The `new-language` skill walks it.

## Development

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists
the commands.

```bash
tests        # unit tests
lint         # Biome and TypeScript
check        # every check: run it before the work is done
e2e          # the browser tests, in three browsers
```

The framework is the flake input `paidia` and, as three npm packages, the links
`.paidia-core`, `.paidia-protocol` and `.paidia-worker` (`nix build
paidia#npm-core --out-link .paidia-core`, and likewise `npm-protocol`, `npm-worker`; for
the lock only). A package's workers are built with only `@paidia/protocol`,
`/worker` and Shiki's three packages, which compile the grammar (`packages.node-modules-workers`; a check that needs the rest says `full = true`), so a framework
change to its UI leaves every package, and its binary-cache entry, as it was (`docs/plan.md` L9;
`checks.language-inputs`).

The flake has two locks: `flake.lock` (nixpkgs, flake-parts and the framework) and
`nix/inputs/flake.lock` (every other input: OxCaml's opam repositories, Rust's toolchains, GHC's
WebAssembly backend). `nix flake update --flake ./nix/inputs` moves the second; `up` updates
both. Most toolchains are pinned in their language's module. `outdated` prints for each the version
here, the newest one and where it asked, and changes nothing; `outdated ruby php` asks for these only.

`nix build .#npm-packages` builds the npm packages, and `npm-release` writes their versions for a release
([docs/npm.md](docs/npm.md)). A tag of the author's stages them on npm and makes a draft of the release on
GitHub. `npm-staged` compares both with what is built here, before the author approves the versions and
publishes the draft.

`nix build .#site` builds the site of examples (`site/`). `cache-push` pushes what a site
fetches to the binary cache, after `main` moves: the packages, and the parts that a package with
libraries is built from (`docs/plan.md` L7, L65). It then checks that each path is there and names any
that is not. It needs a Cachix token with write access, in `CACHIX_AUTH_TOKEN` or stored with `cachix
authtoken`. `cache-push --list` needs none: it prints the paths and their sizes, and uploads nothing.

Version control is Jujutsu. `docs/plan.md` records this repository's decisions; `AGENTS.md` is
for coding agents. A security hole is reported in private: [SECURITY.md](SECURITY.md).

## Licence

MIT OR Apache-2.0, at your option: `LICENSE-MIT`, `LICENSE-APACHE`. A file derived from another
project (the patches of a toolchain, a vendored file) keeps that project's licence, noted in
`REUSE.toml` or beside it. Each language's bundled toolchain keeps its own licences, listed in the
package's `license` (a bundle's own code is `MIT OR Apache-2.0`). The texts lie beside its files, and where
a licence asks for the source, `<name>.SOURCE.txt` says where it is.
