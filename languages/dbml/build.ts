/**
 * Bundles the worker of the DBML package into one classic script, with Graphviz in it as in the Graphviz
 * package. Run by modules/languages/dbml.nix:
 *
 *   node languages/dbml/build.ts <version> <directory of the npm packages> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, packages, out] = process.argv.slice(2);
if (!version || !packages || !out)
  throw new Error("usage: build.ts <version> <packages> <out-dir>");

let left = 0;
const core = (file: string) => join(packages, "@dbml/core/lib", file);

await build({
  configFile: false,
  logLevel: "warn",
  plugins: [
    {
      // The exporters take one function, which quotes a text, from the files that read SQL. Those need ANTLR
      // and its parsers of four SQL dialects, 15 MB that nothing here runs.
      name: "no-sql-parsers",
      load(id) {
        if (id.includes("/parse/ANTLR/parsers/")) {
          left++;
          return "export default class {}";
        }
        if (id.endsWith("/antlr4.web.mjs"))
          return "export class ParseTreeListener {}; export class ParseTreeWalker {}";
        return undefined;
      },
      buildEnd() {
        if (left === 0)
          this.error("DBML has its parsers of SQL elsewhere now: they would be in the bundle");
      },
    },
  ],
  resolve: {
    preserveSymlinks: true,
    alias: {
      "@dbml/parse": join(packages, "@dbml/parse/dist/dbml-parse.mjs"),
      "@dbml/core/database": core("model_structure/database.mjs"),
      "@dbml/core/postgres": core("export/PostgresExporter.mjs"),
      "@dbml/core/mysql": core("export/MysqlExporter.mjs"),
      "@dbml/core/mssql": core("export/SqlServerExporter.mjs"),
      "@dbml/core/oracle": core("export/OracleExporter.mjs"),
      "@viz-js/viz": join(packages, "@viz-js/viz/dist/viz.js"),
    },
  },
  define: {
    __DBML_VERSION__: JSON.stringify(version),
    // Where Emscripten's code would look for a file; there is none.
    "import.meta.url": '""',
  },
  build: {
    outDir: out,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "server.ts"),
      formats: ["iife"],
      name: "dbml",
      fileName: () => "server.js",
    },
  },
});
