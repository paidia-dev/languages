/**
 * Bundles the Ruby files the workers need, each bundle one JSON file, path to text
 * (./engine.ts's `Bundle`). Run by modules/languages/ruby.nix:
 *
 *   node languages/ruby/library.ts <ruby-dir> <out-dir>
 *
 * `<ruby-dir>` is modules/languages/_ruby/wasm.nix's: `lib/` with the standard library as Ruby
 * installs it, and `gems/<name>/` with the gems of Ruby's own distribution. Writes:
 *
 *   ruby-lib.json     the standard library, and the gems a program most often asks for, on the
 *                     same load path: a program says `require "csv"` and needs no RubyGems
 *   ruby-types.json   TypeProf, RBS and repl_type_completor with the signatures of Ruby's core and
 *                     of the libraries below, under `/types` (./server.rb); the signatures without
 *                     their comments, which are most of them
 *   ruby-docs.json    the signatures again with their comments, Ruby's documentation: only the
 *                     editor needs it
 *
 * The files are Ruby's, unchanged but for comments and for one line after Minitest's assertions. One is
 * not: `prism.rb` gives Ruby's own parser the name of the gem, which would be a second copy of it.
 */
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [ruby, out] = process.argv.slice(2);
if (!ruby || !out) throw new Error("usage: library.ts <ruby-dir> <out-dir>");

const LIBRARY = "usr/lib/ruby/4.1.0";

/** What has no use here: it installs gems, builds extensions, or needs a network or processes. */
const LEFT_OUT = [
  /^(bundler|rubygems|syntax_suggest|net|ripper|ruby\/prism\/translation)\//,
  /^(bundler|rubygems|bundled_gems|syntax_suggest|mkmf|un|ripper|ruby\/prism\/translation)\.rb$/,
  /^(open3|open-uri|resolv|ipaddr|expect|socket|pty|win32ole)(\.rb$|\/)/,
];

/** The bundled gems a program can `require`. */
const GEMS = [
  "abbrev",
  "base64",
  "benchmark",
  "csv",
  "getoptlong",
  "logger",
  "matrix",
  "minitest",
  "observer",
  "ostruct",
  "prime",
  "pstore",
  "tsort",
];

/**
 * The libraries whose signatures and documentation the editor knows, beside Ruby's core. `dbm` is
 * not one a page has: `yaml`'s signatures name it.
 */
const SIGNATURES = [
  "benchmark",
  "bigdecimal",
  "bigdecimal-math",
  "date",
  "dbm",
  "delegate",
  "digest",
  "erb",
  "forwardable",
  "json",
  "logger",
  "monitor",
  "optparse",
  "pp",
  "prettyprint",
  "pstore",
  "psych",
  "random-formatter",
  "securerandom",
  "shellwords",
  "singleton",
  "stringio",
  "strscan",
  "tempfile",
  "time",
  "tmpdir",
  "tsort",
  "yaml",
];

const files = (directory: string, pattern: string) =>
  globSync(pattern, { cwd: directory }).sort((a, b) => (a < b ? -1 : 1));

function write(name: string, bundle: Record<string, string>) {
  writeFileSync(join(out as string, name), JSON.stringify(bundle));
  console.log(`${name}: ${Object.keys(bundle).length} files`);
}

const library: Record<string, string> = {};
const standard = join(ruby, "lib");
for (const path of files(standard, "**/*.rb"))
  if (!LEFT_OUT.some((pattern) => pattern.test(path)))
    library[`${LIBRARY}/${path}`] = readFileSync(join(standard, path), "utf8");
for (const gem of GEMS) {
  const directory = join(ruby, "gems", gem, "lib");
  // `hoe` builds gems: minitest has a file for it.
  for (const path of files(directory, "**/*.rb").filter((path) => !path.startsWith("hoe/")))
    library[`${LIBRARY}/${path}`] = readFileSync(join(directory, path), "utf8");
}
// Minitest compares longer values with the program `diff`: without one it shows both. Told in the file
// itself, for a check and for a run that requires it; after its last line, so that no line moves.
const ASSERTIONS = `${LIBRARY}/minitest/assertions.rb`;
if (!library[ASSERTIONS]?.includes("def self.diff=")) throw new Error("Minitest has no `diff=`");
library[ASSERTIONS] += "\nMinitest::Assertions.diff = nil\n";
// TypeProf, repl_type_completor and a program ask for the gem; its extension in C is Ruby's own here.
library[`${LIBRARY}/prism.rb`] = 'require "ruby/prism"\nPrism = Ruby::Prism\n';
write("ruby-lib.json", library);

/** What RubyGems makes of `require`, which it gives for Ruby's own: RubyGems is not here. */
const REQUIRE =
  /^ *# <!--\n *# +rdoc-file=lib\/rubygems\/core_ext\/kernel_require\.rb\n(?: *#.*\n)+/gm;

const types: Record<string, string> = {};
const docs: Record<string, string> = {};
const gem = (name: string, directory: string) => join(ruby, "gems", name, directory);
const code = (from: string, pattern: string, except?: RegExp) => {
  for (const path of files(from, pattern))
    if (!except?.test(path)) types[`types/lib/${path}`] = readFileSync(join(from, path), "utf8");
};
const signatures = (directory: string, pattern: string, except?: RegExp) => {
  const from = gem("rbs", directory);
  for (const path of files(from, pattern)) {
    if (except?.test(path)) continue;
    const text = readFileSync(join(from, path), "utf8").replace(REQUIRE, "");
    types[`types/${directory}/${path}`] = text.replace(/^[ \t]*#.*\n/gm, "");
    docs[`types/${directory}/${path}`] = text;
  }
};
code(gem("typeprof", "lib"), "typeprof/{version,code_range,diagnostic,core,core/**/*}.rb");
code(gem("repl_type_completor", "lib"), "**/*.rb");
code(
  gem("rbs", "lib"),
  "**/*.rb",
  /^rbs\/(cli\/(?!colored_io)|(cli|test|annotate|sorter|unit_test)\.rb$|(test|annotate|unit_test)\/)/,
);
code(standard, "rubygems/{version,deprecate}.rb");
// Without RubyGems', which are not true here.
signatures("core", "**/*.rbs", /^rubygems\//);
for (const name of SIGNATURES) signatures("stdlib", `${name}/**/*.{rbs,yaml}`);
write("ruby-types.json", types);
write("ruby-docs.json", docs);
