# The Go language package (languages/go; docs/plan.md L37): Go's own compiler, linker and language
# server in the browser, each built for a port Go itself supports, `GOOS=js GOARCH=wasm`.
#
#   engines.go pkgs { id ? ; name ? ; aliases ? }
#                         the package directory built by `lib.mkLanguage'
#   packages.go           that
#   packages.go-toolchain the release built from its source for this machine, as its own
#                         `make.bash' does: a GOROOT
#   packages.go-wasm      with it, for the js port: `cmd/compile' and `cmd/link', and every archive
#                         of the standard library
#   packages.go-gopls     gopls for the js port, from its release, with _go/gopls.patch
#   packages.go-library   the library packed for the workers: its archives with the time zones, its
#                         sources, and gopls's cache of them (languages/go/pack.ts, cache.ts)
#   packages.go-workers   run.js and lsp.js (languages/go/build.ts)
#   packages.go-grammar   Shiki's Go grammar with its licence
#   checks.go-conformance the conformance kit: a type error, hover, completion, an inlay hint,
#                         formatting, every example, cancellation
#   checks.go-examples    the examples again, as the kit does not count them separately
#   checks.go-behaviour   input and arguments, a panic, a deadlock, exit codes, files, time zones,
#                         each pack of the library, programs that run at once
#                         (languages/go/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   run   the compiler, the linker and then the program, one after the other, each a process of
#         Go's js port in the worker (languages/go/process.ts). One thread: goroutines take turns on
#         it, and the port waits by returning to the worker's event loop, so nothing needs JSPI or
#         SharedArrayBuffer.
#   lsp   gopls, over the library's sources. What it needs of each package, types and the facts of
#         its checks, is computed here once and shipped as gopls's own cache: the first document
#         does not wait for it.
#
# Whose build it is. The js port is Go's own: the release's tests cover it, `lib/wasm/wasm_exec.js'
# is its glue, and the compiler and the linker are built from the unmodified release by
#   GOOS=js GOARCH=wasm go build -trimpath -ldflags='-s -w' cmd/compile cmd/link
# gopls builds for the port as it is, but asks the `go' command about the packages, and the port
# starts no process. _go/gopls.patch, two places, gives that command to the worker, which answers
# from the list of the library made here (languages/go/go-command.ts), and names its cache without
# reading its own executable. Nothing else is changed.
#
# The source is go.dev's release and not nixpkgs' `go', whose patches put store paths into the
# library; nixpkgs' compiler builds it.
#
# To move to a newer release: change `release' and `goplsRelease' with their hashes, then
# `vendorHash' as `lib.fakeHash', build `.#go-gopls' and take the hash the error names; update the
# examples' expected output, and run `nix flake check'.
#
# Licences, each shipped beside the files: Go, its library and gopls are BSD-3-Clause; what gopls
# is linked with is BSD-3-Clause, MIT and Apache-2.0 (gopls's own list and what it leaves out,
# `gopls.LICENSES.txt'); the grammar is MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  id = "go";
  root = ../../languages/go;

  release = {
    version = "1.27.5";
    hash = "sha256-cri6xmlmaxpycG8HA7q/iTbzFhg6/UzcR5rbKlmzR3k=";
  };
  goplsRelease = {
    version = "0.25.0";
    hash = "sha256-z6QXubvItVIIdcr6giC+LQyH6mNJ91NeBbefydFjM9w=";
    vendorHash = "sha256-fPnB0e+WJRNpL3ue7tbMFwqT3tMOzISfxFurx3yUGUw=";
  };

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
    {
      id = "assembly";
      title = "Assembly";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 40000;
    }
    {
      id = "optimizer";
      title = "Optimizer";
      triggers = [ "change" ];
      kinds = [ "application/vnd.playground.diagnostics+json" ];
      timeoutMs = 40000;
    }
  ];

  examples = [
    {
      name = "Goroutines and a channel";
      file = "channels";
    }
    {
      name = "Generics and iterators";
      file = "generics";
    }
    {
      name = "A web server and its client";
      file = "http";
    }
    {
      name = "Input and arguments";
      file = "input";
    }
    {
      name = "A deadlock";
      file = "deadlock";
      status = "error";
    }
    {
      name = "A type error";
      file = "type-error";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        go-gopls
        go-grammar
        go-library
        go-wasm
        go-workers
        ;
      source = {
        name = "Go";
        description = "Go ${lib.versions.majorMinor release.version} in your browser: compiled and linked by Go's own toolchain and run there, goroutines included, with the whole standard library and Go's language server, gopls. One file, with no network and no modules from it.";
        aliases = [ "golang" ];
        extensions = [ ".go" ];
        inherit outputs;
        inherit (release) version;
        grammar = {
          scopeName = "source.go";
          path = "go.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
            block = [
              "/*"
              "*/"
            ];
          };
          brackets = [
            [
              "{"
              "}"
            ]
            [
              "["
              "]"
            ]
            [
              "("
              ")"
            ]
          ];
          indentUnit = "\t";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "gopls.wasm"
                  "sources.pack"
                  "cache.pack"
                  "library.json"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "run.js";
                files = [
                  "run.js"
                  "config.json"
                  "compile.wasm"
                  "link.wasm"
                  "library.json"
                  "library/core.pack"
                  "library/text.pack"
                  "library/net.pack"
                  "library/rest.pack"
                ];
                features = [ "input" ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.go";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) examples;
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND MIT AND Apache-2.0";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp -r ${go-library}/. ${go-workers}/. $out/
        cp ${go-wasm}/{compile,link}.wasm $out/
        cp ${go-wasm}/LICENSE $out/go.LICENSE
        cp ${go-wasm}/PATENTS $out/go.PATENTS
        cp ${go-gopls}/gopls.{wasm,LICENSE,LICENSES.txt} $out/
        cp ${go-grammar}/go.tmLanguage.json $out/
        cp ${go-grammar}/LICENSE.grammar $out/go.tmLanguage.LICENSE
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines.${id} = cp.mkEngine id (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
      inherit (config.packages) go-gopls go-toolchain go-wasm;

      # What every use of the `go' command here needs: no network, nothing kept.
      environment = ''
        export HOME=$TMPDIR GOCACHE=$TMPDIR/go-cache GOPATH=$TMPDIR/go-path
        export GOENV=off GOPROXY=off GOTOOLCHAIN=local GOTELEMETRY=off CGO_ENABLED=0
        export GOFLAGS="-p=$NIX_BUILD_CORES"
      '';

      goplsSource = pkgs.fetchFromGitHub {
        owner = "golang";
        repo = "tools";
        rev = "gopls/v${goplsRelease.version}";
        inherit (goplsRelease) hash;
      };
      # The modules gopls is linked with, by its own go.sum.
      goplsModules =
        (pkgs.buildGoModule {
          pname = "gopls";
          inherit (goplsRelease) version vendorHash;
          src = goplsSource;
          modRoot = "gopls";
        }).goModules;
    in
    {
      packages = {
        ${id} = package;

        go-toolchain = pkgs.stdenv.mkDerivation {
          pname = "go-toolchain";
          inherit (release) version;
          src = pkgs.fetchurl {
            url = "https://go.dev/dl/go${release.version}.src.tar.gz";
            inherit (release) hash;
          };
          buildPhase = ''
            runHook preBuild
            ${environment}
            export GOROOT_BOOTSTRAP=${pkgs.go}/share/go
            patchShebangs src
            (cd src && bash make.bash)
            runHook postBuild
          '';
          installPhase = ''
            runHook preInstall
            rm -rf pkg/bootstrap pkg/obj
            cp -r . $out
            runHook postInstall
          '';
          # A GOROOT is used as it was built.
          dontFixup = true;
        };

        go-wasm =
          pkgs.runCommand "go-wasm-${release.version}"
            {
              nativeBuildInputs = [
                go-toolchain
                pkgs.jq
              ];
            }
            ''
              ${environment}
              export GOOS=js GOARCH=wasm
              mkdir -p $out/archives
              for tool in compile link; do
                go build -trimpath -ldflags='-s -w' -o $out/$tool.wasm cmd/$tool
              done
              # Every package's archive, as `go build' would link it.
              go list -trimpath -export -f '{{if .Export}}{{.ImportPath}} {{.Export}}{{end}}' std |
                while read -r path archive; do
                  mkdir -p "$out/archives/$(dirname "$path")"
                  cp "$archive" "$out/archives/$path.a"
                done
              # What `go list' says of each, which gopls asks (languages/go/go-command.ts).
              go list -json=ImportPath,Name,GoFiles,Imports std builtin | jq -c -s . > $out/list.json
              cp ${go-toolchain}/lib/wasm/wasm_exec.js ${go-toolchain}/{LICENSE,PATENTS} $out/
            '';

        go-gopls =
          pkgs.runCommand "go-gopls-${goplsRelease.version}" { nativeBuildInputs = [ go-toolchain ]; }
            ''
              ${environment}
              cp -r ${goplsSource} source
              chmod -R u+w source
              cd source/gopls
              cp -r ${goplsModules} vendor
              chmod -R u+w vendor
              patch -p1 < ${./_go/gopls.patch}
              mkdir $out
              GOOS=js GOARCH=wasm go build -mod=vendor -trimpath -ldflags='-s -w' -o $out/gopls.wasm .
              cp ../LICENSE $out/gopls.LICENSE
              cp internal/licenses/licenses.txt $out/gopls.LICENSES.txt
              chmod u+w $out/gopls.LICENSES.txt
              # The notices that list leaves out: of code its modules took from elsewhere.
              for notice in honnef.co/go/tools/{LICENSE-THIRD-PARTY,go/ir/LICENSE} mvdan.cc/gofumpt/LICENSE.google; do
                printf -- '\n-- %s %s --\n\n' "$(dirname $notice)" "$(basename $notice)"
                cat vendor/$notice
              done >> $out/gopls.LICENSES.txt
            '';

        go-grammar = config.npmTask {
          name = "go-grammar";
          files = [ (root + "/grammar.ts") ];
          script = "node languages/go/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        go-library = config.npmTask {
          name = "go-library";
          files = [
            (root + "/pack.ts")
            (root + "/cache.ts")
            (root + "/server.ts")
            (root + "/process.ts")
            (root + "/files.ts")
            (root + "/go-command.ts")
            (root + "/imports.ts")
            (root + "/library.ts")
          ];
          script = ''
            mkdir $TMPDIR/library
            node languages/go/pack.ts $TMPDIR/library ${go-wasm}/list.json ${go-wasm}/archives \
              ${go-toolchain}/src ${release.version}
            node languages/go/cache.ts $TMPDIR/library ${go-gopls}/gopls.wasm ${go-wasm}/wasm_exec.js
          '';
          installPhase = "cp -r $TMPDIR/library $out";
        };

        go-workers = config.npmTask {
          name = "go-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            ../../languages/typescript/adapter.ts
          ];
          script = ''
            mkdir $TMPDIR/workers
            node languages/go/build.ts $TMPDIR/workers ${go-wasm}/wasm_exec.js
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        "${id}-conformance" = cp.checkLanguage pkgs package {
          invalid.text = "package main\n\nfunc main( {\n}\n";
          diagnostic.text = "package main\n\nfunc main() {\n\tvar n int = \"one\"\n\t_ = n\n}\n";
          hover = {
            text = "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(1)\n}\n";
            line = 5;
            character = 7;
            contains = "Println formats using the default formats";
          };
          completion = {
            text = "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Print(1)\n}\n";
            line = 5;
            character = 10;
            label = "Println";
          };
          # An inferred type.
          inlayHints = {
            text = "package main\n\nfunc main() {\n\txs := []int{1, 2}\n\t_ = xs\n}\n";
            contains = "[]int";
          };
        };
        "${id}-examples" = cp.checkLanguage pkgs package { };
        "${id}-behaviour" = config.npmTask {
          name = "go-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/go/behaviour.check.ts ${package}";
        };
      };
    };
}
