---
layout: ../layouts/Page.astro
title: Paidia
---

# Paidia

Code playgrounds for any web page: an editor with diagnostics, hover and completion, a Run
button, and typed outputs. Every program runs in your browser, in a sandbox that reaches
neither the page nor the network, and only when you press Run.

```javascript playground
const greet = (name) => `Hello, ${name}!`;
console.log(greet("playgrounds"));
```

```ocaml playground
let rec fib n = if n < 2 then n else fib (n - 1) + fib (n - 2)
let () = Printf.printf "fib 20 = %d\n" (fib 20)
```

A language that reads input shows its fields when the page asks for them (`inputs`):

```python playground inputs
import sys

name = sys.stdin.readline().strip() or "world"
print(f"Hello, {name}!", sys.argv[1:])
```

## Languages

OCaml, OxCaml, Koka, Effekt, Haskell, JavaScript, TypeScript, Python, Lua, Prolog, Scheme,
Rocq, Agda, Rust, Go, Gleam, Scala, SQL, Standard ML, Typst, WebAssembly and jq,
each with its own examples on [Languages](/languages/). Rust is checked, not run.

## On your site

- **Any page:** the `<paidia-playground>` element, from a flake module that builds the
  languages you choose and the response headers your host needs.
- **Astro and the frameworks:** the npm package `@paidia/core`, with a package for Astro, React,
  Preact, Vue, Svelte, Solid and Angular each (`@paidia/astro`, `@paidia/react`, …;
  [frameworks](https://github.com/paidia-dev/paidia/blob/main/docs/frameworks.md)). In
  Markdown, a fenced block labelled `<language> playground` becomes a playground; this site is
  built that way.
- **Your own language:** a package of workers that speak LSP and a few methods of their own.
  See the framework's
  [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) and
  [protocol](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md).

The framework's
[Paidia on a site](https://github.com/paidia-dev/paidia/blob/main/docs/sites.md) says how to set
it up; this repository's README says which languages are built.
