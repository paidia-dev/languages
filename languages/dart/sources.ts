/** The files the compiler reads for a program: the document, and what it needs beside it. */
import { MAIN, PACKAGES } from "./places.ts";

/** Dart packages as text: each file by its path under `/packages/`, and what a package config says. */
export interface Packages {
  files: Record<string, string>;
  packages: { name: string; languageVersion: string }[];
}

/** What a program that uses files is compiled with (./engine/start.dart and `package:file`). */
export interface Support extends Packages {
  start: string;
}

/** A program as the compiler takes it (./engine/compiler.dart). */
export interface Program {
  files: Record<string, string>;
  main: string;
  packages?: string;
}

const CONFIG = "/package_config.json";

/** Whether a text can name a file: it imports `dart:io` and speaks of files or directories. */
const usesFiles = (text: string): boolean =>
  /\bdart:io\b/.test(text) && /\b(?:File|Directory|Link|FileSystemEntity|FileStat)\b/.test(text);

/** The program of a document, with a site's own libraries. */
export function program(text: string, site: Packages, support: Support): Program {
  const files: Record<string, string> = { ...site.files, [`/${MAIN}`]: text };
  const packages = [...site.packages];
  let main = `/${MAIN}`;
  if ([text, ...Object.values(site.files)].some(usesFiles)) {
    main = "/start.dart";
    Object.assign(files, support.files, { [main]: support.start });
    packages.push(...support.packages);
  }
  if (packages.length === 0) return { files, main };
  files[CONFIG] = config(packages);
  return { files, main, packages: CONFIG };
}

/** The package config of packages that are at `/packages/<name>/`. */
export const config = (packages: Packages["packages"]): string =>
  JSON.stringify({
    configVersion: 2,
    packages: packages.map(({ name, languageVersion }) => ({
      name,
      rootUri: `file://${PACKAGES}${name}`,
      packageUri: "",
      languageVersion,
    })),
  });
