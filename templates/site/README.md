# My site

A website with code that its readers can change and run, made from a template of
[Paidia](https://github.com/paidia-dev/paidia). To build it you need [Nix](https://nixos.org/download/) with flakes.

## See it

```sh
nix run
```

builds the site and serves it at <http://127.0.0.1:4310>. Press Run in a playground. Ctrl-C ends the server. After a
change, run the command again. `nix run . -- --port 8000` takes another port.

- **Nix asks whether to allow the settings in `flake.nix`.** Answer `y`. They name the binary cache that has the
  languages ready. Without it Nix builds compilers for hours, and a Mac stops with an error.
- **If Nix warns that you are not a trusted user,** it leaves the cache out. Then add the two settings of `nixConfig`
  to those of your machine: `nix.settings` on NixOS, elsewhere the file `/etc/nix/nix.conf`, and restart Nix's daemon.
- **In a Git repository** run `git add .` first, because Nix sees only the files that Git knows.

| File | What |
|---|---|
| `pages/` | the pages, published as they stand |
| `flake.nix` | the languages, the host, and how the site is put together |

The other commands are:

```sh
nix build          # the finished site, in result/
nix flake check    # the site, checked as your host serves it
nix flake update   # the newest languages and Paidia
```

## Change it

### Add a page

Copy `pages/index.html` to `pages/lists.html`, and link to it. In a page of a subdirectory, begin the addresses with
`../`, as in `../paidia/element/define.js`.

- **The `<meta>` element with `Content-Security-Policy`** says what the page may load. It refuses scripts and styles
  inside the page, so put yours into files such as `style.css`.
- **The word `precompute`** on a playground has the build write its output into the page. A reader then sees the
  output before anything is downloaded.
- **The build runs every playground,** and stops at a program that ends with an error.

Paidia's documentation has [everything a playground can
do](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md) and [pages to
copy](https://github.com/paidia-dev/paidia/blob/main/docs/examples.md).

### Add a language

Each language has an id in [the list](https://github.com/paidia-dev/languages#languages). Enable it in `flake.nix`:

```nix
ocaml.enable = true;
```

and use it in a page:

```html
<paidia-playground language="ocaml"><pre><code>print_endline "hello"</code></pre></paidia-playground>
```

### Add a library

A small module can stand in the page, as `shapes.py` does in `pages/index.html`. A published library, or a larger one
of your own, becomes part of the language. In `flake.nix`, these lines take the place of `python.enable = true;` and
`lua.enable = true;`:

```nix
python = {
  enable = true;
  libraries = [ "numpy" ];
};
lua = {
  enable = true;
  sources.greeting = ./greeting.lua; # for require("greeting")
};
```

[What each language takes](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#add-libraries) is in the
documentation of the languages.

Your machine then builds the language itself. On Linux with an Intel or AMD processor this takes minutes for most. On
a Mac, or Linux on ARM, it can take hours, and nobody has tried it. [Let Linux build the
site](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#the-binary-cache) there.

### Use a site generator

In `flake.nix`, give `mkPages` what the generator writes, in place of `./pages`. For Hugo, with its project in `hugo/`:

```nix
site = pkgs.stdenvNoCC.mkDerivation {
  name = "pages";
  src = ./hugo;
  nativeBuildInputs = [ pkgs.hugo ];
  buildPhase = "hugo --destination $out";
  dontInstall = true;
};
```

- **The generator's template** needs three things from the head of `pages/index.html`: the policy, the style sheet
  `static.css` and the script. Begin the two addresses with `/paidia/`.
- **A code block in Markdown** can become a playground.
  [How to do it](https://github.com/paidia-dev/paidia/blob/main/docs/generators.md) depends on the generator.
- **Astro needs no `mkPages`,** because Paidia's integration does the same work. `packages.default` is then what Astro
  writes: see [the project](https://github.com/paidia-dev/paidia/blob/main/docs/course.md) and [a derivation that
  builds one](https://github.com/paidia-dev/languages/blob/main/modules/dev/site.nix).

## Publish it

Set `host` in `flake.nix` to your host, run `nix flake check` and `nix build`, and publish the directory `result/`:

| Host | How |
|---|---|
| Cloudflare | `nix run nixpkgs#wrangler -- pages deploy result --project-name my-site` |
| Netlify | `netlify deploy --prod --dir result` |
| GitHub Pages | [with a workflow](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#on-github-pages) |
| a server with NixOS | [in its configuration](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#on-a-server-with-nixos) |
| another server | copy the directory there, and [have the server send the headers](https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md) |

## Licence

The files of the template are under 0BSD: use them as you like, and keep no notice. The playgrounds hold programs of
other people. Their licences are listed in `paidia/licenses.txt` on your site, so keep a link to it, as the page has.
