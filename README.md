<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/languages-horizontal-dark.svg">
    <img src="docs/logo/languages-horizontal.svg" alt="languages" height="64">
  </picture>
</h1>

Programming languages that run in your reader's browser, for playgrounds on any website: an editor that
knows the language, a Run button, and outputs such as a program's text, a plot or a proof. There are 87,
from Python and C to proof assistants, and among them notations that are no programs: chess and Go, formulas,
molecules, sheet music, stories. Shaders draw on the reader's graphics card.

Each is a package for [Paidia](https://github.com/paidia-dev/paidia), the framework that puts the
playground on the page. Paidia's own documentation covers the page, its look and its security. Here
you choose the languages and add them.

- [Languages](#languages), and what to know before you choose one
- [Use them on a site](#use-them-on-a-site), with npm or with Nix
- [Documentation](#documentation)
- [Development](#development)

## Languages

The name links to what the language can do and what it cannot: its editor, input, tests, files and
libraries. For one feature across all of them, see
[the comparison](docs/languages.md#compare-the-languages). The id is the word for `language="…"` on a page, for the npm
package `@paidia/lang-<id>` and for the build with Nix.

"Download" is what a reader fetches for a run and the editor together, compressed. In most languages one who
only runs programs fetches less, and [some programs need more](docs/languages.md#downloads). Everything runs in
current Chrome, Edge, Firefox and Safari unless the last column says otherwise.
[Browsers and phones](docs/languages.md#browsers-and-phones) has the versions.

| Language | Id | What runs it | Download | Worth knowing |
|---|---|---|---|---|
| [Abella](docs/languages.md#abella) | `abella` | Abella | 0.19 MB | Step through a proof |
| [Agda](docs/languages.md#agda) | `agda` | Agda 2.9 | 6.5 MB | Check, not stepping; 16.2 MB more with the standard library |
| [AlphaTex](docs/languages.md#alphatex) | `alphatex` | alphaTab | 0.76 MB | Sheet music and guitar tab, drawn and played |
| [ARM assembly (A64)](docs/languages.md#arm64) | `arm64` | LLVM's assembler, the simulator ASim | 1.0 MB | No floating point; shows registers and memory |
| [Beancount](docs/languages.md#beancount) | `beancount` | rustledger | 1.6 MB | Plain-text accounting: balances, expenses as bars, a journal and queries; no Python plugins |
| [BQN](docs/languages.md#bqn) | `bqn` | CBQN | 0.4 MB | |
| [C](docs/languages.md#c) | `c` | clang 23, C23 | 20.2 MB | 32-bit |
| [C#](docs/languages.md#csharp) | `csharp` | Roslyn and .NET 11 | 15.5 MB | One thread |
| [C++](docs/languages.md#cpp) | `cpp` | clang 23, C++26 | 21.3 MB | 32-bit; `import std` takes 17.1 MB more |
| [Calculi](docs/languages.md#calculus) | `calculus` | deduxit | 2.1 MB | Natural deduction and sequent calculi as files of rules |
| [Catala](docs/languages.md#catala) | `catala` | Catala's own interpreter | 1.1 MB | A law and its program in one text; shows which article gave a value |
| [Cedar](docs/languages.md#cedar) | `cedar` | Cedar | 1.1 MB | Rules on who may do what, tried on a table of requests |
| [Chess](docs/languages.md#chess) | `chess` | chess.js | 0.06 MB | Games in PGN and positions in FEN, drawn as a board; no engine |
| [Clingo](docs/languages.md#clingo) | `clingo` | clingo | 0.7 MB | Answer sets as tables and graphs; 60 seconds and 1 GB |
| [ClojureScript](docs/languages.md#clojurescript) | `clojurescript` | ClojureScript's own compiler | 0.5 MB | Not Clojure on the JVM |
| [Common Lisp](docs/languages.md#common-lisp) | `common-lisp` | ECL | 1.3 MB | No threads and no ASDF |
| [CSS](docs/languages.md#css) | `css` | The browser | 0.2 MB | Draws a page as the reader types |
| [D2](docs/languages.md#d2) | `d2` | D2 | 4.8 MB | Draws a diagram as the reader types |
| [Dart](docs/languages.md#dart) | `dart` | Dart's own compiler | 4.8 MB | No Flutter |
| [DBML](docs/languages.md#dbml) | `dbml` | DBML | 0.61 MB | Draws a database's tables as the reader types, and writes their SQL |
| [Effekt](docs/languages.md#effekt) | `effekt` | Effekt's own compiler | 0.7 MB | No input |
| [egglog](docs/languages.md#egglog) | `egglog` | egglog | 0.7 MB | Draws the e-graph |
| [Elixir](docs/languages.md#elixir) | `elixir` | Elixir on the BEAM | 3.8 MB | Chrome and Edge; elsewhere only on an isolated page |
| [Elpi](docs/languages.md#elpi) | `elpi` | Elpi, a λProlog | 0.53 MB | |
| [English prose](docs/languages.md#english) | `english` | Harper | 1.7 MB | Spelling, grammar and style; finds many mistakes, not all |
| [Erlang](docs/languages.md#erlang) | `erlang` | Erlang on the BEAM or AtomVM | 2.9 MB | AtomVM, outside Chrome and Edge, lacks some features |
| [F#](docs/languages.md#fsharp) | `fsharp` | F#'s own compiler and .NET 11 | 15.5 MB | One thread |
| [Formulas (LaTeX)](docs/languages.md#latex-math) | `latex-math` | Temml, Speech Rule Engine | 0.28 MB | Drawn, said in words and in Braille; no documents |
| [Forth](docs/languages.md#forth) | `forth` | Gforth | 0.48 MB | 32-bit cells |
| [Fortran](docs/languages.md#fortran) | `fortran` | LLVM Flang | 12.3 MB | No coarrays |
| [GitHub Actions](docs/languages.md#github-actions) | `github-actions` | GitHub's own language server | 0.3 MB | Checks a workflow and shows its jobs; nothing runs |
| [Gleam](docs/languages.md#gleam) | `gleam` | Gleam's own compiler | 1.4 MB | No input |
| [GLSL](docs/languages.md#glsl) | `glsl` | The browser's WebGL, checked by glslang | 0.55 MB | Shaders, drawn by the reader's graphics card; they move [where the site allows it](docs/languages.md#glsl) |
| [Go](docs/languages.md#go) | `go` | Go's own compiler | 27.3 MB | About 1 GB of memory |
| [Go (board game)](docs/languages.md#go-game) | `go-game` | Sabaki's rules of Go | 0.05 MB | Draws a game or a diagram on a board |
| [Graphviz (DOT)](docs/languages.md#dot) | `dot` | Graphviz | 0.47 MB | Draws a graph as the reader types |
| [Haskell](docs/languages.md#haskell) | `haskell` | GHC's bytecode interpreter | 36 MB | About 1 GB of memory |
| [HTML](docs/languages.md#html) | `html` | The browser | 0.36 MB | No scripts |
| [Idris 2](docs/languages.md#idris2) | `idris2` | Idris 2's own compiler | 7.0 MB | |
| [Ink](docs/languages.md#ink) | `ink` | inkjs | 0.09 MB | Branching stories, played with a button for each choice |
| [Java](docs/languages.md#java) | `java` | javac 25 and TeaVM | 4.3 MB | No thread pools or virtual threads |
| [JavaScript](docs/languages.md#javascript) | `javascript` | The browser's engine | 1.2 MB | No DOM |
| [jq](docs/languages.md#jq) | `jq` | jq | 0.3 MB | The code is the filter |
| [Koka](docs/languages.md#koka) | `koka` | Koka's own compiler | 5.7 MB | Cannot run some self tail calls |
| [Lean 4](docs/languages.md#lean) | `lean` | Lean's own server | none | **Needs a server of your site** |
| [Linear logic](docs/languages.md#linear-logic) | `linear-logic` | deduxit | 2.1 MB | Proofs and proof nets |
| [LLVM IR](docs/languages.md#llvm-ir) | `llvm-ir` | LLVM, compiled and interpreted | 14.8 MB | 64-bit text needs a newer browser |
| [Logic](docs/languages.md#logic) | `logic` | deduxit | 2.1 MB | Proofs, countermodels, truth tables |
| [Logo](docs/languages.md#logo) | `logo` | jslogo | 0.1 MB | Turtle drawings |
| [Lua](docs/languages.md#lua) | `lua` | Lua 5.5 | 0.14 MB | No files |
| [MessageFormat 2](docs/languages.md#messageformat) | `messageformat` | messageformat | 0.06 MB | Unicode's messages for translation, with every plural form |
| [MiniZinc](docs/languages.md#minizinc) | `minizinc` | MiniZinc with four solvers | 4 MB | 60 seconds and 2 GB |
| [MIPS assembly](docs/languages.md#mips) | `mips` | MARS | 0.21 MB | Shows registers and memory |
| [Modal logic](docs/languages.md#modal-logic) | `modal-logic` | deduxit | 2.1 MB | K to S5, with Kripke models |
| [Molecules (SMILES)](docs/languages.md#smiles) | `smiles` | RDKit | 1.8 MB | Draws structural formulas and counts properties; no reactions |
| [Nix](docs/languages.md#nix) | `nix` | Nix's own evaluator | 2.2 MB | Nothing is built; only `lib` of nixpkgs |
| [OCaml](docs/languages.md#ocaml) | `ocaml` | OCaml's toplevel | 4.6 MB | 31-bit `int`; sessions, as in a notebook |
| [OpenQASM](docs/languages.md#openqasm) | `openqasm` | Microsoft's Quantum Development Kit | 1.8 MB | Quantum circuits, simulated and drawn |
| [OxCaml](docs/languages.md#oxcaml) | `oxcaml` | OxCaml's toplevel | 7.4 MB | As OCaml |
| [PHP](docs/languages.md#php) | `php` | PHP | 3.5 MB | No gd, intl or curl |
| [Prolog](docs/languages.md#prolog) | `prolog` | SWI-Prolog | 2.3 MB | Draws proofs and terms as trees |
| [Python](docs/languages.md#python) | `python` | CPython 3.14 (Pyodide) | 10.1 MB | No threads; numpy and others [with Nix](docs/nix.md#python) |
| [Python with Manim](docs/languages.md#python-manim) | `python-manim` | ManimGX, on CPython 3.14 (Pyodide) | 31.3 MB | Animations that explain mathematics; **your site must let it draw** |
| [Q#](docs/languages.md#qsharp) | `qsharp` | Microsoft's Quantum Development Kit | 1.8 MB | Quantum programs, simulated; draws the circuit |
| [R](docs/languages.md#r) | `r` | R | 16.2 MB | Plots as pictures; CRAN's packages [with Nix](docs/nix.md#r) |
| [RISC-V assembly](docs/languages.md#riscv) | `riscv` | RARS | 0.25 MB | RV32 and RV64; shows registers and memory |
| [Rocq](docs/languages.md#rocq) | `rocq` | Rocq with its Standard Library | 10.2 MB | Step through a proof; 17 MB more at the first `Require` |
| [Rocq with MathComp](docs/languages.md#rocq-server) | `rocq-server` | Rocq's own server | none | **Needs a server of your site** |
| [Ruby](docs/languages.md#ruby) | `ruby` | CRuby | 3.1 MB | No threads |
| [Rust](docs/languages.md#rust) | `rust` | The checker of rust-analyzer | 4.5 MB | **Errors and types only: programs do not run** |
| [Rzk](docs/languages.md#rzk) | `rzk` | Rzk | 1.9 MB | Check, not stepping |
| [Scala](docs/languages.md#scala) | `scala` | Scala 3 on Scala.js | 13.2 MB | Far too slow in Safari, too large for most phones |
| [Scheme](docs/languages.md#scheme) | `scheme` | Chibi, R7RS | 0.6 MB | |
| [Shell](docs/languages.md#shell) | `shell` | Bashkit, in Bash's language | 3.4 MB | Not GNU Bash itself; no network |
| [SMT-LIB](docs/languages.md#smtlib) | `smtlib` | Z3 | 3.8 MB | 20 seconds for each `check-sat` |
| [SPARQL](docs/languages.md#sparql) | `sparql` | Oxigraph | 2.0 MB | Queries over a graph of facts; no endpoint on the network |
| [SQL](docs/languages.md#sql) | `sql` | SQLite | 0.44 MB | Each run starts with a new database |
| [Standard ML](docs/languages.md#sml) | `sml` | SOSML | 0.08 MB | 31-bit `int`; a part of the Basis library |
| [Twelf](docs/languages.md#twelf) | `twelf` | Twelf | 0.8 MB | Check, not stepping |
| [TypeScript](docs/languages.md#typescript) | `typescript` | TypeScript 7 and the browser's engine | 10 MB | No DOM |
| [Typst](docs/languages.md#typst) | `typst` | Typst | 7.5 MB | Latin, Greek and Cyrillic fonts |
| [Uiua](docs/languages.md#uiua) | `uiua` | Uiua | 1.6 MB | Draws arrays and pictures |
| [WebAssembly](docs/languages.md#wat) | `wat` | The browser's engine | 0.32 MB | |
| [x86-64 assembly (GNU syntax)](docs/languages.md#x86-64-gas) | `x86-64-gas` | LLVM's assembler, the emulator Blink | 1.1 MB | Linux programs, up to AVX2 |
| [x86-64 assembly (NASM)](docs/languages.md#x86-64) | `x86-64` | NASM, the emulator Blink | 0.62 MB | Linux programs, up to AVX2 |
| [Zig](docs/languages.md#zig) | `zig` | Zig's own compiler | 4.4 MB | No C code |
| [λ-calculus](docs/languages.md#lambda) | `lambda` | deduxit | 2.1 MB | Untyped, simply typed and System F terms |

Rust is the only one whose programs do not run. Its button says **Activate** in place of Run, and starts the editor's
checks.

## Use them on a site

npm needs Node.js to build the site, and any web server. Nix can also build a package with libraries of your
own, or several packages of one language. The playgrounds are the same.

### With npm

Each language that runs in the browser is an npm package, such as `@paidia/lang-python` or
`@paidia/lang-ocaml`.

1. In the site's project, install the framework and a language, and write the directory that the site
   serves:

   ```bash
   npm install @paidia/core @paidia/lang-python
   npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

   `public/` stands for what the web server serves, here at `/`. To add a second language, such as OCaml, install
   `@paidia/lang-ocaml` too, and write `node_modules/@paidia/lang-ocaml` at the end of the second command. That command
   has to name every language at once.
2. Put a playground on a page:

   ```html
   <script type="module" src="/paidia/element/define.js"></script>
   <paidia-playground language="python">
   print("hello")
   </paidia-playground>
   ```

3. Have the web server send the headers in `public/paidia/headers/`. There are files for nginx, Caddy, Apache,
   Cloudflare and Netlify. Paidia's [hosts.md](https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md) says how to use
   them, also on a host that sends none.

Paidia's [sites.md](https://github.com/paidia-dev/paidia/blob/main/docs/sites.md) goes on from there. To take the
packages from a CDN, with no build at all, read its
[cdn.md](https://github.com/paidia-dev/paidia/blob/main/docs/cdn.md). jsDelivr serves all of them.

### With Nix

A template starts a site, with the binary cache, checks and a page with two playgrounds. In an empty directory:

```bash
nix flake init -t github:paidia-dev/languages
nix run
```

In a flake that you have, built with flake-parts, import this flake's module and enable the languages:

```nix
imports = [ inputs.languages.flakeModules.default ];
perSystem.paidia.languages = {
  ocaml.enable = true;
  python = {
    enable = true;
    libraries = [ "numpy" ];
  };
};
```

`nix build .#playgrounds` builds the directory that the site serves. [docs/nix.md](docs/nix.md) has the whole
flake, a page to go with it, how to publish, the binary cache that saves you hours of building, and the libraries of
each language.

## Documentation

| You want to | Read |
|---|---|
| know what a language can do | [docs/languages.md](docs/languages.md) |
| build a site with Nix, or add libraries | [docs/nix.md](docs/nix.md) |
| set up a site, its pages and its server | Paidia's [documentation](https://github.com/paidia-dev/paidia#readme) |
| add a language here, or move one to a new version | [docs/guide.md](docs/guide.md) |
| publish the npm packages | [docs/npm.md](docs/npm.md) |
| know why something is as it is | [docs/plan.md](docs/plan.md), the list of decisions |
| report a security hole, in private | [SECURITY.md](SECURITY.md) |

## Development

You need Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell, and `menu` lists its commands:

```bash
tests        # unit tests
lint         # Biome and TypeScript
check        # every check: run it before the work is done
e2e          # the browser tests, in three browsers
```

`nix build .#python` builds one language, `nix build .#site` the site of examples in `site/`.
[docs/guide.md](docs/guide.md) goes on from there. Version control is Jujutsu, and `AGENTS.md` is for coding agents.

## Licence

MIT OR Apache-2.0, at your option: `LICENSE-MIT`, `LICENSE-APACHE`.

- **A bundled toolchain** keeps its own licences, listed in the package's `license` (a bundle's own code is
  `MIT OR Apache-2.0`). The texts lie beside its files. Where a licence asks for the source, `<name>.SOURCE.txt`
  says where it is.
- **`templates/`,** which is made to be copied, is under 0BSD: a copy owes nothing, not even a notice.
- **A file derived from another project,** such as a patch of a toolchain or a vendored file, keeps that project's
  licence, noted in `REUSE.toml` or beside it.
