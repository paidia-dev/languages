# Reporting a security hole

Report it in private, never in a public issue: press
[Report a vulnerability](https://github.com/paidia-dev/languages/security/advisories/new) on this repository's page on
GitHub. You need a GitHub account. Only the maintainers and you can read the report.

Which repository:

| The hole is in | Report it to |
|---|---|
| a package's worker, its files, its build, or how it is published | this repository |
| the frame, the page's elements, the server that runs engines, or the `paidia` command | [the framework's](https://github.com/paidia-dev/paidia/security/advisories/new) |
| a compiler or an interpreter itself | its own project; here too, if it gives a program more than the frame or the server's jail allows |

If you are not sure, report it to the framework's.

## What to write

- What a program, a package or a page's text can do that it should not.
- The steps, or a small page or program that shows it.
- The language, the browser or the server, and the version or commit you used.

## What counts

- **A package that does what it should not:** it holds a file that its sources do not give, or it takes one from the network when it
  is built without a hash.
- **A program that harms another:** on a server, it reads or changes the files or the run of another session.
- **A package that weakens the page:** it works only where a protection of the frame is off, and does not say so.

A program runs in a frame without network or access to the page, so one that crashes its own worker, or keeps it busy, is no hole.
The framework's [SECURITY.md](https://github.com/paidia-dev/paidia/blob/main/SECURITY.md) lists what counts there.

## What happens then

The maintainers answer in the report, where you can follow the mend and try it. It is published once a mended version is out, with
your name if you want it there. A mend goes into `main` and the newest release; older releases get none.
