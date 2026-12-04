import initSqlJs from "sql.js";
import { beforeAll, describe, expect, test } from "vitest";
import { analyze, schemaAt } from "./analysis.ts";
import { complete, hover, references } from "./context.ts";
import type { Sql } from "./engine.ts";
import { schemaOutput } from "./schema.ts";
import { changesSchema, eachStatement, isDml, refusal, schemaOnly, significant } from "./script.ts";

let sql: Sql;
beforeAll(async () => {
  sql = await initSqlJs({ useOldExtensionFunctions: false });
});

const SCHEMA = `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'x');
CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total REAL);
`;

/** The text each problem blames. */
const blamed = (text: string) => {
  const analysis = analyze(sql, text);
  return analysis.problems.map((p) => [text.slice(p.start, p.end), p.message]);
};

describe("statements", () => {
  const statements = (text: string) => {
    const db = new sql.Database();
    const found: string[] = [];
    eachStatement(db, text, (s) => {
      found.push(text.slice(s.start, s.end));
    });
    db.close();
    return found;
  };

  test("split where SQLite says, comments and empty statements skipped", () => {
    expect(statements("-- a\nselect 1; ;; select 2 /* x */;\n-- end")).toEqual([
      "select 1;",
      "select 2 /* x */;",
    ]);
  });

  test("a trigger's body is one statement", () => {
    const analysis = analyze(
      sql,
      "create table t(a); create trigger g after insert on t begin select 1; select 2; end;",
    );
    expect(analysis.statements).toHaveLength(2);
    expect(analysis.problems).toEqual([]);
    expect(analysis.schema.get("trigger:g")?.table).toBe("t");
  });

  test("a statement SQLite rejects ends at its semicolon, and the script goes on", () => {
    expect(statements("selec 1; select 2")).toEqual(["selec 1;", "select 2"]);
  });

  test("classification", () => {
    const tokens = (t: string) => significant(t, 0, t.length);
    expect(changesSchema(tokens("-- c\nDROP TABLE t"))).toBe(true);
    expect(changesSchema(tokens("select 1"))).toBe(false);
    expect(isDml(tokens("insert into t values (1)"))).toBe(true);
    expect(isDml(tokens("with c as (select 1) delete from t"))).toBe(true);
    expect(isDml(tokens("with c as (select 1) select * from c"))).toBe(false);
    expect(
      schemaOnly("create table t as select 1 as a;", tokens("create table t as select 1 as a;")),
    ).toBe("create table t AS SELECT * FROM ( select 1 as a) LIMIT 0");
    expect(schemaOnly("create table t (a)", tokens("create table t (a)"))).toBe(
      "create table t (a)",
    );
  });

  test("a run refuses what would leave a file behind", () => {
    const why = (t: string) => refusal(significant(t, 0, t.length));
    expect(why("attach 'x.db' as x")).toMatch(/ATTACH/);
    expect(why("attach database ':' || 'memory:' as x")).toMatch(/ATTACH/);
    expect(why("attach ':memory:' as x")).toBeUndefined();
    expect(why("attach database '' as x")).toBeUndefined();
    expect(why("vacuum main into 'x.db'")).toMatch(/VACUUM INTO/);
    expect(why("vacuum")).toBeUndefined();
    expect(why("select 'attach'")).toBeUndefined();
  });
});

describe("problems", () => {
  test("a syntax error blames the token the parser stopped at", () => {
    expect(blamed("select name form users;")).toEqual([["users", 'near "users": syntax error']]);
    // The same token earlier in the statement is not blamed.
    expect(blamed("select a from t where a = = 1;")).toEqual([["=", 'near "=": syntax error']]);
  });

  test("an incomplete statement blames its last token", () => {
    expect(blamed("select 1 +")).toEqual([["+", "incomplete input"]]);
    expect(blamed("select 1 +;")).toEqual([[";", 'near ";": syntax error']]);
  });

  test("a missing table or column blames its name", () => {
    expect(blamed(`${SCHEMA}select * from nope;`)).toEqual([["nope", "no such table: nope"]]);
    expect(blamed(`${SCHEMA}select missing from users;`)).toEqual([
      ["missing", "no such column: missing"],
    ]);
  });

  test("later statements see the tables earlier ones create", () => {
    expect(blamed(`${SCHEMA}select id, user_id from orders;`)).toEqual([]);
  });

  test("a table made from a query is known without running the query", () => {
    const text =
      "create table big as with recursive c(x) as (select 1 union all select x + 1 from c) select x from c;\nselect x from big;";
    expect(blamed(text)).toEqual([]);
  });

  test("views too deep for SQLite to read are a problem, not a crash", () => {
    let text = "create table b (a); create view v0 as select a from b;";
    for (let i = 1; i <= 20; i++)
      text += `create view v${i} as select x.a from v${i - 1} x, v${i - 1} y;`;
    const analysis = analyze(sql, text);
    expect(analysis.problems.length).toBeGreaterThan(0);
    for (const p of analysis.problems) expect(p.message).toContain("too many references");
    expect(analysis.schema.has("view:v10")).toBe(true);
  });

  test("every erroneous statement has its own problem", () => {
    expect(blamed("selec 1;\nselect 2;\nselec 3;").map(([token]) => token)).toEqual([
      "selec",
      "selec",
    ]);
  });
});

describe("schema", () => {
  test("tables, columns and the statement that made them", () => {
    const analysis = analyze(sql, `${SCHEMA}create view v as select name from users;`);
    const users = analysis.schema.get("table:users");
    expect(users?.columns.map((c) => [c.name, c.type, c.notNull, c.primaryKey, c.default])).toEqual(
      [
        ["id", "INTEGER", false, 1, null],
        ["name", "TEXT", true, 0, "'x'"],
      ],
    );
    expect(SCHEMA.slice(users?.start, users?.end)).toMatch(/^CREATE TABLE users/);
    expect([...analysis.schema.keys()]).toEqual(["table:users", "table:orders", "view:v"]);
  });

  test("the schema output is a tree, or an error with the problems (protocol 5.2)", () => {
    const ok = schemaOutput(analyze(sql, SCHEMA));
    expect(ok.status).toBe("ok");
    expect(ok.items[0]?.kind).toBe("application/vnd.playground.tree+json");
    const bad = schemaOutput(analyze(sql, `${SCHEMA}create table t (a`));
    expect(bad.status).toBe("error");
    expect(bad.items).toHaveLength(1);
    expect(bad.items[0]?.kind).toBe("application/vnd.playground.diagnostics+json");
    const [problem] = (bad.items[0]?.data ?? []) as { severity: number; message: string }[];
    expect(problem?.severity).toBe(1);
    expect(problem?.message).not.toBe("");
    expect(schemaOutput(analyze(sql, "select * from nowhere;")).status).toBe("error");
    expect(schemaOutput(analyze(sql, "")).status).toBe("ok");
  });

  test("the schema so far", () => {
    const analysis = analyze(sql, SCHEMA);
    expect([...schemaAt(analysis, 0).keys()]).toEqual([]);
    expect([...schemaAt(analysis, SCHEMA.indexOf("CREATE TABLE orders")).keys()]).toEqual([
      "table:users",
    ]);
  });

  test("a renamed table keeps its statement", () => {
    const text = "create table a (x);\nalter table a rename to b;";
    const analysis = analyze(sql, text);
    const b = analysis.schema.get("table:b");
    expect(text.slice(b?.start, b?.end)).toBe("create table a (x);");
  });
});

describe("hover", () => {
  const at = (text: string, needle: string, nth = 0) => {
    let i = -1;
    for (let k = 0; k <= nth; k++) i = text.indexOf(needle, i + 1);
    return i + 1;
  };

  test("a table lists its columns with their types", () => {
    const text = `${SCHEMA}select * from users;`;
    const h = hover(analyze(sql, text), at(text, "users", 1));
    expect(h).toContain("**table** `users`");
    expect(h).toContain("`name`: TEXT, not null, default 'x'");
  });

  test("a column shows its declared type, through an alias", () => {
    const text = `${SCHEMA}select u.name from users u;`;
    expect(hover(analyze(sql, text), at(text, "name", 1))).toBe(
      "**column** `users.name`: TEXT, not null, default 'x'",
    );
  });

  test("an unqualified column in the statement's tables", () => {
    const text = `${SCHEMA}select total from orders;`;
    expect(hover(analyze(sql, text), at(text, "total", 1))).toBe("**column** `orders.total`: REAL");
  });

  test("nothing for what is not a name from the schema", () => {
    const text = `${SCHEMA}select 1 from users;`;
    expect(hover(analyze(sql, text), at(text, "select", 2))).toBeNull();
  });
});

describe("completion", () => {
  const labels = (text: string, offset = text.length) =>
    complete(analyze(sql, text), offset).map((c) => c.label);

  test("keywords, functions and the tables so far", () => {
    const l = labels(`${SCHEMA}SEL`);
    expect(l).toContain("SELECT");
    expect(l).toContain("count");
    expect(l).toContain("users");
  });

  test("a statement's own tables give their columns first", () => {
    const l = labels(`${SCHEMA}select  from orders`, SCHEMA.length + 7);
    expect(l.slice(0, 3)).toEqual(["id", "user_id", "total"]);
  });

  test("after a dot: the columns of that table or alias only", () => {
    expect(labels(`${SCHEMA}select u. from users u`, SCHEMA.length + 9)).toEqual(["id", "name"]);
    expect(labels(`${SCHEMA}select orders.`)).toEqual(["id", "user_id", "total"]);
  });

  test("nothing inside a string or a comment", () => {
    expect(labels(`${SCHEMA}select 'ab`)).toEqual([]);
    expect(labels(`${SCHEMA}select 1 -- ab`)).toEqual([]);
  });

  test("an unfinished statement continues past whitespace", () => {
    expect(labels(`${SCHEMA}select * from `)).toContain("orders");
  });
});

describe("references", () => {
  test("tables with aliases, joins and lists", () => {
    const t = "select * from users as u, main.orders o join users on o.user_id = users.id";
    expect(references(significant(t, 0, t.length))).toEqual([
      { alias: "u", table: "users" },
      { alias: "o", table: "orders" },
      { alias: "users", table: "users" },
    ]);
  });
});
