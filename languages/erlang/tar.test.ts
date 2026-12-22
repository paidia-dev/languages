import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { entries } from "./tar.ts";

it("reads the files of an archive that tar wrote, and only them", () => {
  const dir = mkdtempSync(join(tmpdir(), "erlang-tar-"));
  try {
    mkdirSync(join(dir, "lib/a/ebin"), { recursive: true });
    writeFileSync(join(dir, "lib/a/ebin/a.beam"), new Uint8Array(1000).fill(7));
    writeFileSync(join(dir, "lib/empty"), "");
    execFileSync("tar", ["--format=ustar", "--sort=name", "-cf", "out.tar", "lib"], { cwd: dir });
    const tar = execFileSync("cat", [join(dir, "out.tar")]);
    const found = [...entries(new Uint8Array(tar))];
    expect(found.map((f) => [f.path, f.bytes.length])).toEqual([
      ["lib/a/ebin/a.beam", 1000],
      ["lib/empty", 0],
    ]);
    expect(found[0]?.bytes.every((b) => b === 7)).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
