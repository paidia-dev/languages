# The languages with Nix

For the author of a site that is built with Nix: how to choose languages, give them libraries of your
own, and offer several packages of one language. A site without Nix takes the
[npm packages](../README.md#with-npm), which hold each language as it is, without added libraries.

- [Put languages on a site](#put-languages-on-a-site): from [the template](#from-the-template), or
  [in a flake that you have](#in-a-flake-that-you-have); then on [GitHub Pages](#on-github-pages) or
  [a server with NixOS](#on-a-server-with-nixos)
- [Add libraries](#add-libraries), then [language by language](#libraries-language-by-language)
- [Several packages of one language](#several-packages-of-one-language)
- [Other settings of a language](#other-settings-of-a-language)
- [Lean and Rocq on a server of yours](#lean-and-rocq-on-a-server-of-yours)
- [Without flake-parts](#without-flake-parts)
- [Check your code natively](#check-your-code-natively)

## Put languages on a site

### From the template

The template is a small site that builds and passes its checks as it is. In an empty directory:

```bash
nix flake init -t github:paidia-dev/languages
nix run
```

Nix asks whether to allow the settings of the new flake, which name [the binary cache](#the-binary-cache). Answer `y`.
The site is then at <http://127.0.0.1:4310>. Its `README.md` goes on from there: a page, a language, a library, a site
generator, and publishing.

### In a flake that you have

These are the parts of the template, for a flake built with flake-parts. The pages are in `public/`:

```nix
{
  inputs.languages.url = "github:paidia-dev/languages";
  inputs.paidia.follows = "languages/paidia";
  # The nixpkgs of the languages, so that their packages come from the binary cache (below).
  inputs.nixpkgs.follows = "languages/nixpkgs";
  inputs.flake-parts.follows = "languages/flake-parts";
  outputs = inputs: inputs.flake-parts.lib.mkFlake { inherit inputs; } {
    imports = [ inputs.languages.flakeModules.default ];
    systems = [ "x86_64-linux" ];
    perSystem =
      { config, pkgs, ... }:
      let
        inherit (config.packages) playgrounds;
        pages = inputs.paidia.lib.mkPages pkgs {
          site = ./public;
          inherit playgrounds;
        };
      in
      {
        paidia = {
          languages.python.enable = true;
          languages.ocaml.enable = true;
          base = "/paidia/";
          host = "cloudflare"; # or netlify, nginx, caddy, apache, none
          site = config.packages.default;
        };
        packages.default = pkgs.runCommand "site" { } ''
          cp -r --no-preserve=mode ${pages} $out
          cp -r --no-preserve=mode ${playgrounds} $out/paidia
          cp $out/paidia/headers/_headers $out
        '';
      };
  };
}
```

- **`packages.playgrounds`** comes from the module: the directory with the languages, the sandbox and the elements.
- **`mkPages`** runs every playground of the pages, and stops the build at one that fails. It writes the output of each one
  with `precompute` into its page. For a site generator, `site` is the derivation that runs it.
- **`packages.default`** is the whole site, with the playgrounds where `base` says. `_headers` is for Cloudflare and Netlify.
  For Apache, copy `headers/htaccess` to `$out/paidia/.htaccess` in its place.
- **`nix flake check`** checks the finished site as `host` serves it, because `paidia.site` names it.

A page loads the elements from `/paidia/`, here `public/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:">
    <title>Hello</title>
    <link rel="stylesheet" href="/paidia/element/static.css">
    <script type="module" src="/paidia/element/define.js"></script>
  </head>
  <body>
    <paidia-playground language="python" precompute><pre><code>print("hello")</code></pre></paidia-playground>
    <paidia-playground language="ocaml"><pre><code>print_endline "hello"</code></pre></paidia-playground>
  </body>
</html>
```

To look at the site with its headers:

```bash
nix build
nix run github:paidia-dev/paidia -- test-server result --mode site
```

Paidia's [sites.md](https://github.com/paidia-dev/paidia/blob/main/docs/sites.md) goes on with the page. Its
[building.md](https://github.com/paidia-dev/paidia/blob/main/docs/building.md#with-nix) says what is in the directory and
which options there are. The module imports Paidia's own, so every option of `paidia` is there.

### On GitHub Pages

GitHub Pages sends no headers, so set `host = "none";`. In the repository's settings, under Pages, choose "GitHub
Actions" as the source. Then this workflow, `.github/workflows/pages.yml`, checks and publishes the default package of
the flake at each push:

```yaml
name: Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.pages.outputs.page_url }}
    steps:
      - uses: actions/checkout@v7
      - uses: cachix/install-nix-action@v32
      - run: nix flake check --accept-flake-config
      - run: nix build --accept-flake-config
      - uses: actions/upload-pages-artifact@v5
        with:
          path: result/
      - id: pages
        uses: actions/deploy-pages@v5
```

A project's site is served below its name, as `/my-site/`. Write the addresses in the pages without the first slash,
`paidia/element/define.js`, as the template does.

### On a server with NixOS

Set `host = "caddy";`. With the site's flake as the input `my-site` of the server's, and `inputs` in its `specialArgs`:

```nix
{ inputs, pkgs, ... }:
let
  site = inputs.my-site.packages.${pkgs.stdenv.hostPlatform.system}.default;
in
{
  services.caddy = {
    enable = true;
    virtualHosts."example.org".extraConfig = ''
      root * ${site}
      encode zstd gzip
      import ${site}/paidia/headers/Caddyfile
      file_server
    '';
  };
  networking.firewall.allowedTCPPorts = [ 80 443 ];
}
```

Paidia's [hosts.md](https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md) has nginx, which takes
`headers/nginx.conf` in the same way, and every other host.

### The binary cache

The public cache <https://paidia.cachix.org> holds the package of every language, built from `main`. With it a
site downloads the packages, instead of building compilers for hours. Name it in the Nix configuration, in the flake
or in CI (`cachix/cachix-action` with `name: paidia`, no token):

```nix
nixConfig = {
  extra-substituters = [ "https://paidia.cachix.org" ];
  extra-trusted-public-keys = [ "paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=" ];
};
```

What the cache saves you depends on what your site asks for:

| Your site has | On Linux with an Intel or AMD processor | On a Mac, or Linux on ARM |
|---|---|---|
| languages as they are, also with another `id`, `name` or `aliases` | they are downloaded | they are downloaded: a package holds the same files on every machine |
| a language with libraries, sources or [another setting](#other-settings-of-a-language) of yours | your machine builds it, [in minutes for most](#how-long-the-build-takes) | your machine builds it with its compilers, which can take hours. Nobody has tried this |

- **OxCaml** is the exception: a Mac builds it, and so does Linux on ARM.
- **Your own nixpkgs** does for languages as they are. For one with libraries let it follow that of this flake, as
  above, or your machine builds the compilers too. Never let this flake follow yours: then nothing is in the cache.
- **On a Mac without the cache** the build ends with an error that asks for a machine of the kind `x86_64-linux`. So it
  does with a commit of `main` that is not in the cache yet.
- **A Mac can leave the libraries to Linux.** Build the site in CI on Linux, or give Nix a Linux builder.

## Add libraries

Two arguments of a language add code that a program can import:

```nix
paidia.languages.lua = {
  enable = true;
  libraries = [ "inspect" ];
  sources.greeting = ./greeting.lua;
};
```

- **`libraries`** are published packages, in most languages a list. An entry is a package or a path or, where
  nixpkgs has a set for the language, a name in that set.
- **`sources`** is your own code, by the name that a program imports: a path, or a flake input (`inputs.mine`,
  `inputs.mine + "/src"`).

Your site builds the package, and [the next section](#libraries-language-by-language) says what each language
takes. This holds for them:

- **Nothing is fetched** when a page runs: the libraries are in the package. A library that asks a server for
  data may build, but its request fails in the page.
- **The licences are yours to decide on.** The build refuses none, except in [Python](#python).
- **Several modules of your flake** can each add to both arguments. Lists are joined, and so are attribute sets,
  by name. It is an error if two modules set the same name, or both set an argument that is no such collection, such as
  Haskell's `language`. Haskell's `extensions` are joined too.
- **Without either argument** the package is the one from [the binary cache](#the-binary-cache).

More holds for Fortran, Gleam, Go, JavaScript, Lean, Lua, Prolog, Rocq, Ruby, Scala, Scheme, SQL, TypeScript and
Zig:

- **The build stops** at a library that does not compile or needs what a browser lacks, and says which and why:
  `paidia: prolog: native: it has a C part (twice.c), which the SWI-Prolog of a page cannot load`.
- **The editor knows the libraries** as the run does, with errors, hover and completion where the language has
  them. The definition of a name in one of them does not open.
- **A program that asks for another library** gets the language's own error, and then the list of what is there:
  `This playground has inspect, greeting.polite.`
- **Every library is downloaded with the language,** whether a program imports it or not.
- **One library in two versions,** or with the name of a source, is an evaluation error.
- **The build's log** names each library's licence and size: `lua: inspect 3.1.3-0: licence MIT: 9.3 kB, 2.7 kB to
  download, 1 module`. The package's `libraries.json` lists the same (`license`), and the text lies beside the
  library's files (`licenseText`) where its source has one. For an npm library it names every package that is bundled
  into it. "Not found" means that neither the package nor a known text at the root of its source says the licence.

### How long the build takes

A package with libraries is a new one, so your machine builds it. The binary cache has the compilers and other
parts for most languages. What is left takes under two minutes, for Agda about four, and for R some 15 with
`ggplot2` and `dplyr`, because each R package is compiled twice.

The parts are downloaded once: 55 MB that all languages share, and 174 MB for R, some 30 MB for Scala, 15 MB or
less for any other.

The cache lacks the parts of these languages, which your machine then builds as well:

| Language | To build its parts, once |
|---|---|
| OxCaml | 60 minutes |
| Go | 7 minutes |
| Haskell | 5 minutes |
| Lean; Rocq, also on a server; TypeScript; C#, F# | a minute or less |

## Libraries, language by language

A language that is not here takes no libraries. The snippets go into `paidia.languages`, and
leave out `enable = true;`, without which a language is not on the site. `pkgs` is an argument of
`perSystem`, and a hash that you do not know yet is `lib.fakeHash` first: the build then names the right one.

### Agda

```nix
agda.libraries = [ "Data.Nat" "Data.Vec" ];
```

`libraries` are the modules of Agda's standard library that a program may import, each with all that it
imports. The list takes the place of [the default one](../modules/languages/agda.nix). `[ ]` leaves the library
out. There are no `sources`.

### C# and F#

```nix
csharp = {
  libraries = [
    (pkgs.fetchurl {
      url = "https://www.nuget.org/api/v2/package/Humanizer.Core/2.14.1";
      name = "Humanizer.Core.2.14.1.nupkg";
      hash = "sha256-…";
    })
  ];
  sources.mine = ./mine;
};
```

- `libraries` are NuGet packages, `.nupkg` files.
- `sources`: a directory, or a list of files, becomes the assembly `mine.dll`. F# compiles the files in the order of
  the list, and those of a directory by name (`1-Line.fs`, `2-Basket.fs`).
- A package that needs what .NET lacks in a browser stops the build with its name.

### Common Lisp

```nix
common-lisp.sources.mine = ./mine.lisp;
```

A source is one file, for `(require "mine")`. It is compiled to ECL's bytecode when the package is built, and can
ask for another in the same way. There are no `libraries`.

### Dart

```nix
dart = {
  libraries = [ ./vendor/characters ];
  sources.mine = ./mine;
};
```

- `libraries` are packages of pub.dev, each a directory: the archive that
  `https://pub.dev/api/archives/<name>-<version>.tar.gz` gives, unpacked. Nothing resolves versions, so list what a
  package depends on too.
- `sources`: a Dart package, with `pubspec.yaml` at the directory's root and its libraries in `lib/`. A program
  imports `package:mine/…`.
- Each public library is compiled when the package is built. An error stops the build with the compiler's words.

### Fortran

```nix
fortran.sources.mine = ./mine;
```

Both arguments take the sources of modules: a file, or a directory, of which `src` is taken where there is one. A
program uses the modules by their own names. A main program among them is left out.

### Gleam

```nix
gleam = {
  libraries = [ ./gleam ];
  sources.greeting = ./greeting;
};
```

- `libraries` are directories with a `gleam.toml` and the `manifest.toml` that `gleam deps download` writes. Every
  entry of `dependencies` is taken, and with a `src` the package itself.
- `sources`: a module, a directory of modules (`greeting/polite.gleam` is `greeting/polite`), or a Gleam package. They
  can have JavaScript of their own (`.mjs`).
- A package that needs Node.js's modules, or Erlang, cannot be there.

### Go

```nix
go = {
  libraries = [ { module = "rsc.io/quote"; version = "v1.5.2"; hash = "sha256-…"; } ];
  sources."example.com/greeting" = ./greeting;
};
```

- `libraries` are modules. The hash is that of the module proxy's files, for the module and all it needs.
  `packages = [ "." "sub/dir" ]` takes a part of a module.
- `sources`: a directory of packages, by its import path.
- A package that uses cgo cannot be there.

### Haskell

```nix
haskell = {
  libraries = [ "lens" "optics" ];
  sources.mine = ./mine;
};
```

- `libraries` are names in nixpkgs' `haskellPackages`, at the versions there, or a function of that set
  (`hs: [ hs.lens ]`). Packages with Template Haskell work.
- `sources`: a cabal package, with `mine.cabal` at the directory's root, or
  `{ src = ./mine; dependencies = [ … ]; }`.

### Idris 2

```nix
idris2 = {
  libraries = [ "contrib" "linear" ];
  sources.My = ./My;
};
```

- `libraries` are names of Idris's own packages, or packages as nixpkgs' `buildIdris` makes them, each with what it
  depends on. The list takes the place of the default, which is the one above.
- `sources`: a file is the module of that name. The modules of a directory are named by their paths below it, so
  `My.A` is `./My/A.idr`.
- A package with a part in C cannot be there.

### JavaScript and TypeScript

```nix
javascript = {
  libraries = [ ./npm ];
  sources.greeting = ./greeting.ts;
};
```

- `libraries` are directories with a `package.json` and its `package-lock.json`. Every entry of `dependencies` is taken.
  `{ src = ./npm; imports = [ "preact" "preact/hooks" ]; }` names the modules.
- `sources`: a TypeScript or JavaScript file, or a directory of them, checked strictly.
- A package that needs Node.js's modules cannot be there. In TypeScript neither can one without types.

### Koka and Effekt

```nix
koka.sources = {
  "my/lib" = ./lib.kk; # import my/lib
  shapes = ./shapes; # import shapes/round, from ./shapes/round.kk
};
```

A file is the module of its name. The modules of a directory are named by their paths below it, and the module
`shapes` itself is `./shapes.kk` beside the directory. In Effekt the files end in `.effekt`. There are no `libraries`.

**A Koka module that does not compile.** The modules are compiled when the package is built, and the build stops at one
that the compiler rejects. With `onReject = "skip"` it leaves the module out, names it in the log and compiles the
rest again. A module that imports it is left out too. Expect this of a module that needs a C or JVM library
(`std/os/*`), because this compiler makes JavaScript only. A module starts anew with each run, its state too.

### Lean

```nix
lean = {
  libraries = [ "Cli" ];
  sources.Greeting = ./Greeting;
};
```

- `libraries` are names in nixpkgs' `leanPackages`, built by the Lean of this package.
- `sources`: a `.lean` file, for `import Greeting`, or a directory of modules: `Greeting/Polite.lean` is
  `Greeting.Polite`.

nixpkgs has the packages for its own Lean, which may be older. Where one does not compile, take the revision for this
Lean, with a function of the set:

```nix
lean.libraries = lean: [
  (lean.batteries.overrideAttrs {
    version = "4.37.0";
    src = pkgs.fetchFromGitHub {
      owner = "leanprover-community";
      repo = "batteries";
      tag = "v4.37.0";
      hash = "sha256-…";
    };
  })
];
```

### Lua

```nix
lua = {
  libraries = [ "inspect" ];
  sources.greeting = ./greeting;
};
```

- `libraries` are names in `pkgs.lua55Packages`, packages with their modules under `share/lua/5.5`, or sources with a
  rockspec.
- `sources`: a file, or a directory of modules: `greeting/polite.lua` is `greeting.polite`.
- A library with a part in C cannot be there.

### Nix

```nix
nix = {
  libraries = [ (pkgs.fetchFromGitHub { owner = "numtide"; repo = "flake-utils"; rev = "…"; hash = "sha256-…"; }) ];
  sources.mine = ./mine;
};
```

- `libraries` are sources of Nix libraries. This one is found as `<flake-utils>`, by its `repo` or its `pname`.
- `sources`: a file or a directory, found as `<mine>`.
- Every `.nix` file must parse, and the library itself must import. Otherwise the build stops with Nix's words.
- `<nixpkgs>` is always nixpkgs' `lib` alone, without the packages. The editor does not look into libraries.

### OCaml

```nix
ocaml = {
  libraries = [ pkgs.ocamlPackages.angstrom ];
  sources.mine = ./mine;
};
```

- `libraries` are findlib libraries, as nixpkgs' `ocamlPackages` has them.
- `sources`: a dune library, a directory whose `dune` file has `(library (name mine))`.

### OxCaml

```nix
oxcaml = {
  libraries.angstrom = "*";
  sources.mine = ./mine;
};
```

- `libraries` is an attribute set here: a package of OxCaml's or the official opam repository, and its version. `"*"`
  leaves the choice to opam.
- `sources`: a dune library, as for OCaml.

### Prolog

```nix
prolog = {
  libraries = [ ./packs/func ];
  sources.greeting = ./greeting;
};
```

- `libraries` are packs: directories with `pack.pl` and `prolog/`.
- `sources`: a file, for `library(greeting)`, or a directory, for `library(greeting/polite)`.
- A pack with a part in C cannot be there.

### Python

```nix
python.libraries = [ "numpy" "Pillow" "matplotlib" ];
```

- **What there is:** numpy, Pillow, matplotlib and their dependencies, sympy and mpmath. The names are those of
  Pyodide's own packages. Any other of them is an evaluation error until
  [this repository](../modules/languages/_python/package.nix) has checked its licence, and what Pyodide does not have cannot be
  there. There are no `sources`; a page can put modules [beside the code](languages.md#python).
- **In a program** `import` is enough. `plt.show()` shows each figure as an SVG image in the output. A package that
  you did not name is a `ModuleNotFoundError`, and the message names those that are there.
- **In the editor** the types of the packages are known, so `np.` completes.
- **Download:** each package comes when a program first imports it: 13 MB for numpy, Pillow and matplotlib. The editor
  takes 0.9 MB more for them.
- **Licences:** the texts that the packages do not carry themselves (FreeType's, Qhull's, Agg's and the fonts') are in
  the package's `licenses/`, and `licenses/index.json` names the text of each licence.

### R

```nix
r = {
  libraries = [ "ggplot2" "dplyr" "MASS" ];
  sources.mine = ./mine;
};
```

- **`libraries`** are names in nixpkgs' `rPackages`, which are CRAN's with `_` for `.`. R's recommended packages
  (`MASS`, `Matrix`, `lattice`, `nlme`, `survival` and the others) are named the same way.
- **`sources`:** an R package, a directory with a `DESCRIPTION` file, for `library(mine)`. A name that is not the one in
  `DESCRIPTION` stops the build.
- **What cannot be there:** a package that does not compile for the browser, or that calls a C function which is not
  there. The build stops with its name and the reason. A package that opens a connection or starts a process builds, and
  gives R's error when a program uses that.
- **In a program** `library()` takes a package. The editor completes and explains its functions, from its help pages.
- **Download:** a package comes when a program first names it, with those it needs.

### Rocq

```nix
rocq = {
  libraries = [ "coq-record-update" ];
  sources.Mine = ./Mine;
};
```

- `libraries` are names in `pkgs.rocqPackages_9_1`, packages with a `src`, or sources with a `_CoqProject` or a `dune`
  theory.
- `sources`: a directory, for `From Mine Require Import Greeting.`, or a `.v` file.
- A library with an OCaml plugin cannot be there, and so neither can MathComp 2.

`rocq-server`, [on a server of yours](#lean-and-rocq-on-a-server-of-yours), takes names in `pkgs.rocqPackages_9_3` and
packages made with that set, those with OCaml plugins too. Sources are as above; one with a plugin has to be a package.

### Ruby

```nix
ruby = {
  libraries = [ "rainbow" ];
  sources.greeting = ./greeting.rb;
};
```

- `libraries` are gems: names in nixpkgs' set `rubyPackages_4_1` (they work already, although nixpkgs does not have that
  set yet), gems as `pkgs.buildRubyGem` makes them, or sources with a gemspec.
- `sources`: a `.rb` file, for `require "greeting"`, or a directory, for `require "greeting/polite"`.
- A gem with a part in C cannot be there.

### Scala

```nix
scala = {
  libraries = [ { dep = "com.lihaoyi::fansi::0.5.1"; hash = "sha256-…"; } ];
  sources.greeting = ./greeting;
};
```

- `libraries` are named by `dep`, in the words of Scala's build tools, for Scala 3 and Scala.js 1. The hash is that of
  the library with all it needs from Maven Central. An entry can also be a jar, or a directory of jars.
- `sources`: a `.scala` file or a directory of them, each with a `package` and none with a main method. They are compiled
  with each program.
- A library for the JVM alone, or one that needs npm, cannot be there. The macros of a library do not run, and so
  neither does `derives` where it is one.
- The editor has errors for the libraries, and no more.

### Scheme

```nix
scheme = {
  libraries = [ "lassik-string-inflection" ];
  sources.greeting = ./greeting;
};
```

- `libraries` are names in `pkgs.akkuPackages`, packages like them, or sources, with R7RS libraries (`.sld`).
- `sources`: a `.sld` file, or a directory of them: `greeting/polite.sld` is `(greeting polite)`.
- A library with a part in C, or for R6RS alone, cannot be there.

### SQL

```nix
sql.sources.shop = ./shop.sql;
```

A source is a database: a script of SQL, which the build runs, or an SQLite file. `ATTACH 'shop' AS shop` opens a copy
of it, which ends with the run. There are no `libraries`, and no extensions of SQLite, which are in C.

### Zig

```nix
zig = {
  libraries = [ ./vendor/clap ];
  sources.mine = ./mine;
};
```

- `libraries` are directories with a `build.zig` and its `build.zig.zon`, and those that they need. Every module that
  their build scripts offer is there.
- `sources`: a file, or a directory with `root.zig` or `<name>.zig`. It can import the other modules by their names.
- What cannot be there: a module that links C or that a build makes, and a build script that asks for more than a target.

## Several packages of one language

A lesson on optics and one on parsers need different libraries. Build two packages from the same `engine`, each under
a name of its own:

```nix
paidia.languages = {
  ocaml-optics = {
    engine = "ocaml";
    name = "OCaml with optics"; # what the reader sees
    aliases = [ "optics" ];
    libraries = [ config.packages.optics ]; # a library of the site's own flake
  };
  ocaml-parsers = {
    engine = "ocaml";
    aliases = [ "parsers" ];
    libraries = [ pkgs.ocamlPackages.angstrom ];
  };
};
```

`config` and `pkgs` are arguments of `perSystem`. A page names one or the other:

```html
<paidia-playground language="optics">…</paidia-playground>
<paidia-playground language="parsers">…</paidia-playground>
```

- **Nothing is shared.** Each package has its own compiler, editor and downloads. A program that uses a library of the
  other is an error ("Unbound module").
- **Names are unique on a site.** Every language takes `id` (by default the attribute's name), `name` and `aliases`. OCaml
  has the alias `ml` by default, so give each package aliases of its own, or `[ ]`.

## Other settings of a language

A language that is not here has only `id`, `name`, `aliases` and what [its libraries](#libraries-language-by-language)
take. These snippets leave out `enable = true;` too.

### The default logic

`logic`, `linear-logic`, `modal-logic`, `lambda` and `calculus` take the logic that a playground starts with, and the line
`% fragment: minimal` in a playground still changes it:

```nix
logic.fragment = "intuitionistic";
```

### Fonts for Typst

`extraFonts` adds fonts for a script that the package's own do not have:

```nix
typst.extraFonts = [
  {
    package = pkgs.noto-fonts-cjk-sans;
    files = [ … ]; # below the package's share/fonts
    license = "OFL-1.1";
    licenseText = …; # the path of the licence's text
    notice = …; # the copyright line
  }
];
```

[The module](../modules/languages/typst.nix) says how to replace the default fonts (`fonts`, `fontAliases`, `mathFont`).

### The edition of Haskell

```nix
haskell = {
  language = "GHC2024"; # the default; null leaves GHC's own
  extensions = [ "LambdaCase" ];
  fileName = "Main.hs"; # what GHC's messages call the program
};
```

`fileName` is the name of a file without a directory.

## Lean and Rocq on a server of yours

`lean`, and `rocq-server` with MathComp, are native programs. They run on a server that your site operates, a
[remote](https://github.com/paidia-dev/paidia/blob/main/docs/remote.md), which that page of Paidia's sets up. Read there
what you are taking on.

1. Enable the language on the site as any other.
2. Give its package to the remote, in the list of its engines:

   ```nix
   engines = [ (paidia.lib.mkRemoteEngines pkgs [ inputs.languages.packages.${system}.lean ]) ];
   ```

3. Name the remote in a script of the site, and give it to the playgrounds of the language:

   ```html
   <script type="module">
     import { configure } from "/paidia/element/define.js";

     configure({
       remotes: {
         lean: {
           url: "wss://run.example.org/remote/",
           // Your site gives each reader a ticket, so that nobody else uses the server.
           ticket: async () => {
             const answer = await fetch("/ticket");
             if (!answer.ok) throw new Error(`/ticket: HTTP ${answer.status}`);
             return answer.text();
           },
         },
       },
     });
   </script>
   <paidia-playground language="lean" remote="lean">
     <pre><code>theorem swap (p q : Prop) (h : p ∧ q) : q ∧ p := ⟨h.right, h.left⟩

   #check swap</code></pre>
   </paidia-playground>
   ```

   Paidia's [remote.md](https://github.com/paidia-dev/paidia/blob/main/docs/remote.md#the-page) says what else the
   page needs, and how the tickets are made.

**In place of the browser's Rocq.** The two Rocqs can stand side by side, as `rocq` and `rocq-server`. To have the
native one for every page that says `rocq`, give it that name:

```nix
rocq = {
  engine = "rocq-server";
  aliases = [ "coq" "v" ];
};
```

The licence texts of what these two run lie in `licenses/` beside the worker, each with where its source is
(`nix build .#rocq-server-remote`, `nix build .#lean-remote`).

## Without flake-parts

`inputs.languages.engines` has a function for each language, `pkgs: args: package`. It takes the same arguments as the
module. A language as it is stands in `inputs.languages.packages`. Paidia's `lib.mkPlaygrounds` makes the directory of
them:

```nix
{
  inputs.languages.url = "github:paidia-dev/languages";
  inputs.nixpkgs.follows = "languages/nixpkgs";
  inputs.paidia.follows = "languages/paidia";
  outputs =
    { nixpkgs, languages, paidia, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
    in
    {
      packages.${system}.playgrounds = paidia.lib.mkPlaygrounds pkgs {
        packages = [
          languages.packages.${system}.python
          (languages.engines.lua pkgs { libraries = [ "inspect" ]; })
        ];
      };
    };
}
```

`nix build .#playgrounds` builds it. The rest of the site is made [as above](#in-a-flake-that-you-have). A check of it is
`paidia.lib.checkSite pkgs { site = …; base = "/paidia/"; host = "cloudflare"; }`.

## Check your code natively

**Exercises and cells.** Paidia's `lib.checkExercises` runs those of a site on any package in the build
([building.md](https://github.com/paidia-dev/paidia/blob/main/docs/building.md#cells-and-exercises-that-are-files)).

**OCaml.** `inputs.languages.lib.ocamlCheck pkgs` is the library that the tests of an OCaml exercise use, with QCheck: the
findlib package `playground-check`, with the module `Check`. So the same tests also run with your native OCaml. A
test in `double/double.ml`:

```ocaml
let double x = x + x

let () = Check.equal "double 2" ~print:string_of_int ~expected:4 (fun () -> double 2)

let () = if List.exists (fun v -> not v.Check.passed) (Check.verdicts ()) then exit 1
```

Beside it stand `dune-project`, with the one line `(lang dune 3.13)`, and `dune`:

```lisp
(test
 (name double)
 (libraries playground-check))
```

`nix flake check` runs it with this in `perSystem`:

```nix
checks.double =
  pkgs.runCommandCC "double"
    {
      nativeBuildInputs = [
        pkgs.ocamlPackages.ocaml
        pkgs.ocamlPackages.findlib
        pkgs.ocamlPackages.dune_3
        (inputs.languages.lib.ocamlCheck pkgs)
      ];
    }
    ''
      cp -r ${./double} double
      chmod -R u+w double
      dune test --root double
      touch $out
    '';
```

**Haskell.** The package's `passthru.native = { ghc; flags; fileName; }` is what you need to compile as the page does: the
newest native release of the page's GHC branch, the `-X` flags for the language and the extensions, and the name that
GHC's messages give the program. This check, in `perSystem` too, compiles and runs a program of yours:

```nix
checks.haskell =
  let
    inherit (inputs.languages.packages.${pkgs.stdenv.hostPlatform.system}.haskell) native;
  in
  pkgs.runCommandCC "haskell" { nativeBuildInputs = [ native.ghc ]; } ''
    export LC_ALL=C.UTF-8
    cp ${./Main.hs} ${native.fileName}
    ghc -Wall ${pkgs.lib.escapeShellArgs native.flags} ${native.fileName} -o main
    ./main > $out
  '';
```
