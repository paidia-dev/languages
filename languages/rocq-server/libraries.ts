/**
 * A site's libraries for Rocq on a remote (docs/plan.md L61):
 *
 *   node languages/rocq-server/libraries.ts <given.json> <out-dir> <rocq> <user-contrib>
 *
 * - **A package that is built**, as those of nixpkgs are, has its files in the server's own library
 *   (modules/languages/_rocq/server.nix), under `<user-contrib>` as in the package: here is only
 *   what the list says of it.
 * - **A source**, published or the site's own (../rocq/theories.ts), is compiled by the Rocq that
 *   runs there, into `libraries/<name>/`, a directory for `ROCQPATH` (./remote.ts). `ROCQPATH` as
 *   it is given has what it may require.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildLibraries, type Given, licenceOf, type Made } from "../libraries-build.ts";
import { makeTheories } from "../rocq/theories.ts";

/** What `rocq` says of an error: `File "./Mine/Pair.v", line 2, characters 7-19:`, the message. */
const MESSAGE =
  /^File "(?:\.\/)?(.*?)", line (\d+), characters (\d+)-\d+:\s*(?:Error:\s*)?([\s\S]*)/m;

/** A package that is built. */
function installed(library: Given["libraries"][number], root: string): Made {
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".vo"),
  );
  return {
    name: library.name,
    version: library.version,
    licence: licenceOf(library),
    modules: files.map((file) => file.slice(0, -3).replaceAll("/", ".")).sort(),
    bytes: files.reduce((sum, file) => sum + statSync(join(root, file)).size, 0),
    files: {},
  };
}

await buildLibraries((given, [rocq = "", tree = ""]) => {
  const isBuilt = ({ path }: { path: string }) => existsSync(join(path, tree));
  const built = given.libraries.filter(isBuilt);
  const rest = { ...given, libraries: given.libraries.filter((l) => !isBuilt(l)) };
  return [
    ...built.map((library) => installed(library, join(library.path, tree))),
    ...makeTheories(rest, {
      plugins: `which only a package that is built has, with its files in ${tree}`,
      compile: ({ dir, project, files }) => {
        const names = project.flatMap((line) => {
          const [, flag = "", at = "", logical = ""] = /^(\S+) (\S+) "(.*)"$/.exec(line) ?? [];
          return [flag, at, logical];
        });
        for (const file of files) {
          const { status, stderr } = spawnSync(rocq, ["compile", "-q", ...names, file], {
            cwd: dir,
            encoding: "utf8",
          });
          if (status === 0) continue;
          const [, at, line, column, text = ""] = MESSAGE.exec(stderr) ?? [];
          return at === undefined
            ? `${file}:1:1: ${stderr.trim()}`
            : `${at}:${line}:${Number(column) + 1}: ${text.trim()}`;
        }
        return undefined;
      },
      files: (compiled) => Object.fromEntries(compiled.map(([path, data]) => [`/${path}`, data])),
    }),
  ];
}, "on the server");
