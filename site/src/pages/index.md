---
layout: ../layouts/Page.astro
title: code-playgrounds
---

# code-playgrounds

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

## Languages

OCaml, OxCaml, Koka, Effekt, Haskell, JavaScript, TypeScript, Python, Lua, Prolog, Scheme,
Rocq, Agda, Rust, Gleam, SQL, Standard ML and Typst,
each with its own examples on [Languages](/languages/). Rust is checked, not run.

## On your site

- **Any page:** the `<code-playground>` element, from a flake module that builds the
  languages you choose and the response headers your host needs.
- **Astro and Solid:** the npm package `code-playgrounds`. In Markdown, a fenced block labelled
  `<language> playground` becomes a playground; this site is built that way.
- **Your own language:** a package of workers that speak LSP and a few methods of their own.
  See the framework's
  [guide](https://github.com/playgroundkit/code-playgrounds/blob/main/docs/guide.md) and
  [protocol](https://github.com/playgroundkit/code-playgrounds/blob/main/the framework's docs/protocol.md).

The framework's [README](https://github.com/playgroundkit/code-playgrounds#readme) says how to
set it up; this repository's says which languages are built.
