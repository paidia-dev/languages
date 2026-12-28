# The npm packages

For the maintainer: how to release the npm packages of the languages, and what holds for their versions, sizes and
licences. Each language that runs in the browser is a package `@paidia/lang-<id>`, for sites without Nix. `rocq-server`
and `lean` run on a site's own server and have none. How a site uses a package is in the
[README](../README.md#with-npm), and the reasons are in [plan.md](plan.md), L74.

<!-- unpublished -->
Nothing is published yet: the first release comes with Paidia 1.0.0.
<!-- /unpublished -->

- [A release](#a-release), and [what to do if npm refuses a package](#if-npm-refuses-a-package)
- [Before the first release](#before-the-first-release)
- [What there is](#what-there-is) to build
- [Versions](#versions)
- [Size](#size)
- [Licences](#licences)
- [A new language](#a-new-language)

## A release

A release is the maintainer's to make: it pushes a tag and publishes.<!-- unpublished --> The first time,
[make the names on npm](#before-the-first-release) before step 3.<!-- /unpublished -->

1. `npm-release npm-2027-01-31` builds all packages and writes a row for each that changed, with the tag
   that publishes it.
   - The tag is `npm-` and the date. A second one that day ends in `.2`.
   - You can name packages, with a [step](#versions) or without: `npm-release npm-2027-01-31 lua=major rust`.
   - A security fix in Paidia's frame documents changes no language's files: name every package then.
   - The first time, it also takes the sentences out of README, `AGENTS.md` and `docs/` that say nothing is
     published yet.
2. Read the diff, run `check`, commit, and push `main`. Run `cache-push`, as the
   workflow takes the engines from the cache.
3. Make a signed tag at that commit and push it. (`jj tag set` makes one without a signature.)

   ```bash
   git tag -s npm-2027-01-31 -m "Paidia languages, 2027-01-31" <commit>
   git push origin refs/tags/npm-2027-01-31
   ```

   `.github/workflows/release.yml` builds the packages again and compares them with their rows. A reviewer lets the job `publish` run, which stages them on npm. Nobody can install a
   staged version yet. The last job makes a draft of the release on GitHub, which readers do not see.
4. When all three jobs are done, at the tag's commit, logged in to npm and to GitHub (`gh auth login`), run
   `npm-staged npm-2027-01-31`. It downloads each staged archive and the draft, and compares them with what
   is built here. It ends with 0 only when all of this holds:
   - Every version of the tag is staged under the dist-tag `latest`, or published already, with the archive
     built here. No other version of a language waits, but for the [stand-ins](#before-the-first-release) that hold
     new names. (npmjs.com shows a SHA-1 for a staged version, and
     no sha512 to compare with `INTEGRITY`.)
   - The draft has the text and the `SHA512SUMS` that are made here, and no other file.
5. Only if it ends with 0: approve on npmjs.com the versions it lists, and no stand-in. npm asks for the second
   factor, and takes up to 100 versions at once. Its page shows ten until you press "Load more". If it says
   that the batch is still active, run `npm-staged` again: it says which versions are published.
6. Then publish the draft, with the button on its page or with this:

   ```bash
   gh release edit npm-2027-01-31 --draft=false --repo paidia-dev/languages
   ```

`npm-staged` reads `npm stage list --json` and what `npm stage download` writes, by the code of npm 11.19,
and the draft with `gh release view` and `gh release download`. It has run against stand-ins for both only.
The versions and the draft of the first tag are the first real ones: look at its output for them with care.

### If npm refuses a package

The job stages the others and fails at its end. Its log names the ones left
out, and there is no draft on GitHub yet. A staged version cannot be staged again, so first approve the ones
that were staged:

1. Run `npm-staged`. It ends with 1, and names the versions that are missing and the missing draft. If it
   names anything else, approve nothing. Otherwise approve the versions it lists.
2. Mend the cause, such as a name without its trusted publisher, and run the failed jobs again on GitHub.
   The job leaves alone each version that is published with the same archive and stages the rest, and the
   last job makes the draft.
3. Do the steps 4 to 6 for the rest: `npm-staged` ends with 0 now.

The workflow keeps its archives for 7 days; after that run all its jobs again, not the failed ones
alone.

## Before the first release

npm lets a workflow publish a package only once its name exists. The names are made once, from the
maintainer's computer, with npm 11.15 or newer:

1. On npmjs.com, the organization `paidia` exists, and the account has two-factor authentication.
2. Do the first two steps of a release (above): they name the packages of the tag. Then stage an empty stand-in for each. That
   makes the name. npm publishes an empty placeholder of its own for it, `0.0.0-stage`, which anybody can see. The
   stand-in, `0.0.0-name`, only waits:

   ```bash
   names=$(mktemp -d)
   for id in $(node npm/release.ts list npm-2027-01-31); do
     mkdir "$names/$id"
     printf '{ "name": "@paidia/lang-%s", "version": "0.0.0-name" }\n' "$id" > "$names/$id/package.json"
     npm stage publish "$names/$id" --tag=next --access=public
   done
   ```

   Why not the archives themselves: they are 0.5 GB, and npm's pages do not say whether a version that was
   rejected can be staged again.

   **Reject no stand-in yet.** npm drops a name, and the trust of the next step with it, once nothing of the
   package waits and nothing is published.

3. Trust the workflow for each name. npm asks for the second factor once, and "skip for the next 5 minutes"
   covers the rest:

   ```bash
   for id in $(node npm/release.ts list npm-2027-01-31); do
     npm trust github "@paidia/lang-$id" --file release.yml --repo paidia-dev/languages --env npm \
       --allow-stage-publish --yes
     sleep 2
   done
   ```

4. On GitHub, make the environment `npm` with the maintainer as required reviewer and the tags `npm-*`
   alone, and a tag ruleset on `npm-*`. The head of the workflow lists these settings.
5. Push the tag, compare and approve the versions, the steps 3 to 5 of a release, within two days of step 3
   here. npm drops a trusted publisher whose first publish does not succeed within two days, and its page does
   not say that staging alone counts.
6. Now reject the stand-ins, on npmjs.com. `npm-staged` lists the ones that are left. When it lists none, publish
   the draft, step 6 of a release.
7. Let no token publish. This is "Require two-factor authentication and disallow tokens" in a package's settings
   on npmjs.com, and the workflow still publishes:

   ```bash
   for id in $(node npm/release.ts list npm-2027-01-31); do npm access set mfa=publish "@paidia/lang-$id"; done
   ```

8. Two texts say that nothing of this has run, and `npm-release` leaves them, as they are true up to
   here. Change them by hand: "Not run yet" at the head of `.github/workflows/release.yml`, and above, after the
   steps of a release, that `npm-staged` has run against stand-ins only.

## What there is

| Output | What |
|---|---|
| `nix build .#npm-<id>` | one package's directory: `package.json`, `README.md`, the licences, and `cdn/`, a built directory with the one language in it |
| `nix build .#npm-packages` | all of them, a directory each |
| `nix build .#npm-tarballs` | their archives, and `INTEGRITY`, the sha512 of each as npm shows it for a published version (`npm view <name>@<version> dist.integrity`) |
| `nix build .#checks.x86_64-linux.npm` | installs every archive into an empty project, gives them all to `paidia site`, and opens one in a browser |

## Versions

Each package has a version of its own. It is not the toolchain's, which often is no version that npm takes;
the README and the release's text name that one.

| Step | When |
|---|---|
| major | something that a page may name is gone (the language, an alias, an output, an option or its value), or the package needs the next major version of Paidia |
| minor | the package holds another version of its toolchain, has something new to name, or needs a newer minor version of Paidia |
| patch | anything else: a mend here, or a patch of Paidia that changes the package's files |

A version moves only when the package's own files change. `npm-release` finds that out, writes the versions
to `npm/releases.json`, and takes a larger step by hand where the rule cannot see the reason. It refuses a
smaller one.

**The Paidia it needs.** `@paidia/core` is a peer of each package, and optional, as a page may take the
framework from a CDN. Its range goes from the minor version that the package was built with to the next
major one: `^1.4.0` for a package built with 1.4.2. A patch never raises it, so a patch installs wherever
the version before it did. What npm does with it (seen with npm 11.19 and a registry on loopback):

| A site | npm |
|---|---|
| installs a language beside a `@paidia/core` outside the range | refuses, `ERESOLVE` |
| has both, and moves `@paidia/core` alone out of the range | warns, and keeps the language as it is |
| installs a language and no `@paidia/core` | installs the language alone |

So a site moves both in one command, which each package's README says.

## Size

jsDelivr serves no package over 150 MiB (157 MB). What counts is the size of its files unpacked,
not that of its archive. Go is over it, at 161 MB: its README says that a site serves it itself. npm takes
larger packages, and unpkg serves them.

`npm/sizes.json` holds the size of each package, and the check fails
when one grows by more than a tenth. After a growth that is meant:

```bash
packages=$(nix build --no-link --print-out-paths .#npm-packages)
node npm/check.ts "$packages" - --write
```

## Licences

`checks.npm` looks into the files that the workers load, also inside archives, and holds the package's
`license` and texts to what it finds:

- A known library leaves a trace in the program that holds it. The package then has its notice, and its
  licence in `license`.
- `license` allows each part that a text lists on a line of its own with its version and licence, such as
  `serde 1.0.228 MIT OR Apache-2.0`. The lists of Rust's crates are written that way.
- Each licence in `license` has its text in the package. A licence that asks for the source (GPL, LGPL,
  MPL, EPL, EUPL) is also named in `<name>.SOURCE.txt`.

So a toolchain's new version that drops a notice, or brings a library, fails the check. It finds only the
libraries in `LIBRARIES` in `npm/licences.ts`. **To add a row** after a new toolchain, or when a library
turns up without its notice, write:

| Field | What |
|---|---|
| `traces` | bytes that every program with the library holds and no other: an error message of its own, or numbers from one of its tables |
| `notice` | a few words that only its notice has, such as its holder's name |
| `licence` | its SPDX identifier |

A licence that no package had yet also takes a row in `TEXTS`, with words from its text, and has to be on
the list in `.claude/rules/licences.md`.

## A new language

It gets its package from the list of ids. What you add:

- **Its size,** in `npm/sizes.json` ([Size](#size)).
- **Its source,** if its toolchain is under a licence that asks for it (GPL, LGPL, MPL, EPL, EUPL). The language's module
  writes `<name>.SOURCE.txt` with `modules/languages/_source.nix`. The check says so when it is missing.
- **A row in `npm/licences.ts`** for each library that its toolchain links, if there is none ([Licences](#licences)).

**Its name on npm** has to exist before the workflow can publish under it. So between steps 2 and 3 of
[a release](#a-release), for the new language alone:

1. Stage an empty stand-in, with the commands in step 2 of [the first release](#before-the-first-release). In the
   loop, write the new id in place of `$(node npm/release.ts list …)`, as in `for id in lua; do`.
2. Trust the workflow for the name, with the commands in step 3 there and the same change.

Then go on with step 3 of the release, within two days: npm drops a trusted publisher whose first publish does not
succeed by then. Reject the stand-in only after step 5 of the release, when the language's first version is published.
Then shut out tokens for the new name, with the command in step 7 there.
