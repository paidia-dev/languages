import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// What `.github/workflows/release.yml` lets the job with the OIDC token run (L74): it names its tools
// itself, and what it takes from the build is checked there.
const workflow = readFileSync(
  join(import.meta.dirname, "../.github/workflows/release.yml"),
  "utf8",
);
const publish = /^ {2}publish:\n([\s\S]*?)^ {2}release:$/m.exec(workflow)?.[1] ?? "";

const release = workflow.slice(workflow.search(/^ {2}release:$/m));

/** A step of a job, from its name to the next step. */
function step(name: string, job = publish): string {
  const found = job.split(/^ {6}- /m).find((part) => part.startsWith(`name: ${name}`));
  if (found === undefined) throw new Error(`no step named ${name}`);
  return found;
}

/** The lines of a step's `run: |`. */
const script = (text: string) =>
  text
    .slice(text.indexOf("run: |\n") + 7)
    .split("\n")
    .map((line) => line.slice(10));

const storePathOf = (file: string) => realpathSync(file).split("/").slice(0, 4).join("/");
function onPath(name: string): string {
  for (const dir of (process.env["PATH"] ?? "").split(delimiter)) {
    try {
      return realpathSync(join(dir, name));
    } catch {}
  }
  throw new Error(`${name} is not on PATH`);
}

const dirs: string[] = [];
function directory(): string {
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("the job that holds the OIDC token", () => {
  it("is the one job, and runs neither the repository's code nor a tool that another job named", () => {
    expect(workflow.match(/^\s+id-token: write\b/gm)).toHaveLength(1);
    expect(publish).toMatch(/^\s+id-token: write\b/m);
    expect(publish).not.toMatch(/actions\/checkout|nix develop|nix run|nix build|\bnpx\b|npm ci/);
    expect(publish).not.toMatch(/\bneeds\.|GITHUB_PATH|\bPATH=/);
    for (const [, action] of workflow.matchAll(/^\s+(?:- )?uses: (\S+)/gm))
      expect(action, "an action is pinned to a commit").toMatch(/@[0-9a-f]{40}$/);
  });

  // The dev shell and the flake's `unit` check run on these two.
  it("runs the Node.js and npm of the dev shell", () => {
    const stage = step("Stage each package");
    expect(stage.match(/^\s+NODE_STORE: (\S+)$/m)?.[1]).toBe(storePathOf(process.execPath));
    expect(stage.match(/^\s+NPM_STORE: (\S+)$/m)?.[1]).toBe(storePathOf(onPath("npm")));
  });

  it("runs npm with no setting of the environment or of a file", () => {
    const lines = script(step("Stage each package"));
    // From fetching the store paths to the first call of npm.
    const from = lines.findIndex((line) => line.includes("nix-store --realise"));
    const to = lines.findIndex((line) => line.startsWith("have=$(npm --version)"));
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    const dir = directory();
    const [home, temp, work] = ["home", "temp", "work"].map((name) => join(dir, name)) as [
      string,
      string,
      string,
    ];
    for (const made of [home, temp, work]) mkdirSync(made);
    for (const at of [dir, work]) writeFileSync(join(at, "package.json"), "{}\n");
    for (const at of [home, work, dir]) writeFileSync(join(at, ".npmrc"), "init-license=file\n");
    // To a file: npm exits before a pipe takes the error it prints while it reads its configuration.
    const stderr = openSync(join(dir, "stderr"), "w");
    const ran = spawnSync(
      "bash",
      [
        "-e",
        "-c",
        `${lines.slice(from + 1, to).join("\n")}\nnpm stage --help > /dev/null\nnpm config get init-license`,
      ],
      {
        cwd: work,
        encoding: "utf8",
        stdio: ["ignore", "pipe", stderr],
        env: {
          PATH: process.env["PATH"] ?? "",
          HOME: home,
          RUNNER_TEMP: temp,
          npm_config_init_license: "from-env",
          "npm_config_init-license": "from-dash",
          NODE_STORE: storePathOf(process.execPath),
          NPM_STORE: storePathOf(onPath("npm")),
        },
      },
    );
    closeSync(stderr);
    expect(readFileSync(join(dir, "stderr"), "utf8")).toBe("");
    expect(ran.stdout).toBe("ISC\n");
  });

  it("stages each archive but one that is published, and fails at the end for one that npm refuses", () => {
    const lines = script(step("Stage each package"));
    const from = lines.findIndex((line) => line.startsWith("integrity() {"));
    expect(from).toBeGreaterThanOrEqual(0);
    const dir = directory();
    mkdirSync(join(dir, "release"));
    const files = ["lua-1.0.0", "go-1.2.0", "x86-64-gas-1.0.1"].map(
      (version) => `paidia-lang-${version}.tgz`,
    ) as [string, string, string];
    for (const file of files) writeFileSync(join(dir, "release", file), file);
    writeFileSync(join(dir, "release/SHA512SUMS"), files.map((file) => `0  ${file}\n`).join(""));
    const published = `sha512-${createHash("sha512").update(files[0]).digest("base64")}`;
    // npm's stand-in: Lua is published with this archive, Go with another, and npm refuses Go's.
    const npm = `npm() {
      case "$1 $2" in
        "view @paidia/lang-lua@1.0.0") echo "${published}" ;;
        "view @paidia/lang-go@1.2.0") echo sha512-other ;;
        "stage publish") echo "staged \${3##*/}"; [[ $3 != *-go-* ]] ;;
      esac
    }`;
    const ran = spawnSync("bash", ["-e", "-c", `${npm}\n${lines.slice(from).join("\n")}`], {
      encoding: "utf8",
      // No socket as its input, or bash reads the machine's start files as for a remote shell.
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env["PATH"] ?? "",
        GITHUB_WORKSPACE: dir,
        NODE_STORE: storePathOf(process.execPath),
      },
    });
    expect(ran.stdout.trim().split("\n")).toEqual([
      "published already: @paidia/lang-lua@1.0.0",
      `staged ${files[1]}`,
      `staged ${files[2]}`,
    ]);
    expect(ran.stderr).toBe(`not staged: ${files[1]}\n`);
    expect(ran.status).toBe(1);
  });

  it("takes archives of languages alone from the build", () => {
    const check = script(step("The artifact holds")).join("\n");
    const run = (setup: (dir: string) => void) => {
      const dir = directory();
      for (const file of ["SHA512SUMS", "release-notes.md", "paidia-lang-x86-64-gas-1.0.12.tgz"])
        writeFileSync(join(dir, file), "");
      setup(dir);
      return spawnSync("bash", ["-c", check], { cwd: dir }).status;
    };
    expect(run(() => {})).toBe(0);
    expect(run((d) => writeFileSync(join(d, ".npmrc"), "registry=http://x/"))).toBe(1);
    expect(run((d) => writeFileSync(join(d, "paidia-core-1.0.0.tgz"), ""))).toBe(1);
    expect(run((d) => writeFileSync(join(d, "paidia-lang-lua-1.0.0-rc.1.tgz"), ""))).toBe(1);
    expect(run((d) => mkdirSync(join(d, "node_modules")))).toBe(1);
    expect(run((d) => symlinkSync("/etc/passwd", join(d, "paidia-lang-x-1.0.0.tgz")))).toBe(1);
    expect(run((d) => rmSync(join(d, "release-notes.md")))).toBe(1);
  });
});

describe("the job that makes the release", () => {
  /** What the job asks of `gh` where these releases are there, a line of tag and `isDraft` each. */
  function run(...releases: string[]): string[] {
    const gh = `gh() {
      if [ "$2" = list ]; then printf '%s\\n' "$RELEASES"; else echo "$*"; fi
    }`;
    const lines = script(step("The draft", release)).join("\n");
    const { status, stdout, stderr } = spawnSync("bash", ["-e", "-c", `${gh}\n${lines}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env["PATH"] ?? "",
        GITHUB_REPOSITORY: "o/r",
        TAG: "npm-2027-01-31",
        RELEASES: releases.join("\n"),
      },
    });
    expect(stderr).toBe("");
    expect(status).toBe(0);
    return stdout.trimEnd().split("\n");
  }
  const draft =
    "release create npm-2027-01-31 --repo o/r --draft --verify-tag --title npm-2027-01-31 --notes-file release/release-notes.md release/SHA512SUMS";

  it("makes a draft, and never publishes one", () => {
    expect(run()).toEqual([draft]);
    // The second release of a day has its own.
    expect(run("npm-2027-01-31.2 false", "npm-2027-01-30 true")).toEqual([draft]);
  });

  it("puts it in the place of the one that an earlier run left", () => {
    const gone = "release delete npm-2027-01-31 --repo o/r --yes";
    expect(run("npm-2027-01-31 true", "npm-2027-01-30 false")).toEqual([gone, draft]);
  });

  it("leaves a published release alone", () => {
    expect(run("npm-2027-01-31 true", "npm-2027-01-31 false")).toEqual([
      "published already: npm-2027-01-31",
    ]);
  });
});
