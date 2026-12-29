import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeAll, describe, expect, test } from "vitest";
import { analyze, schemaAt } from "./analysis.ts";
import { complete, definition, hover, references } from "./context.ts";
import { Connection, type Sqlite } from "./engine.ts";
import { schemaOutput } from "./schema.ts";
import { changesSchema, eachStatement, isDml, refusal, schemaOnly, significant } from "./script.ts";

let sqlite: Sqlite;
beforeAll(async () => {
  sqlite = await sqlite3InitModule();
});

const SCHEMA = `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'x');
CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total REAL);
`;

/** The text each problem blames. */
const blamed = (text: string) => {
  const analysis = analyze(sqlite, text);
  return analysis.problems.map((p) => [text.slice(p.start, p.end), p.message]);
};

/** Where each blamed token starts (a UTF-16 index). */
const blamedAt = (text: string) => analyze(sqlite, text).problems.map((p) => p.start);

describe("statements", () => {
  const statements = (text: string) => {
    const db = new Connection(sqlite);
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
      sqlite,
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
    // The same token earlier in the statement (index 24) is not blamed.
    expect(blamed("select a from t where a = = 1;")).toEqual([["=", 'near "=": syntax error']]);
    expect(blamedAt("select a from t where a = = 1;")).toEqual([26]);
  });

  test("SQLite's byte offset is counted in UTF-16 after text that is not ASCII", () => {
    // As a byte offset, 30 would be the `1` at the end.
    const text = "select '😀😀😀😀😀😀', a form t where b = 1;";
    expect(blamed(text)).toEqual([["t", 'near "t": syntax error']]);
    expect(blamedAt(text)).toEqual([30]);
    const column = `${SCHEMA}select 'ü', missing from users;`;
    expect(blamedAt(column)).toEqual([column.indexOf("missing")]);
  });

  test("an error without an offset is placed by the name in its message", () => {
    // SQLite gives no offset for `no such table`.
    expect(blamed("select 'é😀', x from t;")).toEqual([["t", "no such table: t"]]);
  });

  test("a command of the sqlite3 program is told as one, with the query that answers the same", () => {
    const [tables, mode] = blamed("create table t(a);\n.tables\n.mode box\nselect 1;\n");
    expect(tables?.[0]).toBe(".tables");
    expect(mode).toEqual([".mode box", ".mode is a command of the sqlite3 program, not SQL"]);
    const query = tables?.[1]?.split("here: ")[1] ?? "";
    const db = new Connection(sqlite);
    db.exec("create table t(a unique); create view v as select 1; create index i on t(a)");
    expect(db.rows(query)).toEqual([["t"], ["v"]]);
    db.close();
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
    const analysis = analyze(sqlite, text);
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

describe("values", () => {
  const row = (query: string) => {
    const db = new Connection(sqlite);
    try {
      return db.rows(query)[0];
    } finally {
      db.close();
    }
  };

  test("integers are exact beyond 2^53", () => {
    expect(row("select 9007199254740993, 9223372036854775807, 42")).toEqual([
      9007199254740993n,
      9223372036854775807n,
      42,
    ]);
  });

  test("FTS5, R-tree and percentile are built in", () => {
    const db = new Connection(sqlite);
    try {
      db.exec(
        "create virtual table d using fts5(body); insert into d values ('the quick fox'), ('a lazy dog');",
      );
      expect(db.rows("select body from d where d match 'fox'")).toEqual([["the quick fox"]]);
      db.exec("create virtual table r using rtree(id, x0, x1); insert into r values (1, 0, 5);");
      expect(db.rows("select id from r where x0 <= 3 and x1 >= 3")).toEqual([[1]]);
      expect(db.rows("select median(x) from (select 1 x union select 2 union select 9)")).toEqual([
        [2],
      ]);
    } finally {
      db.close();
    }
  });
});

describe("schema", () => {
  test("tables, columns and the statement that made them", () => {
    const analysis = analyze(sqlite, `${SCHEMA}create view v as select name from users;`);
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
    const ok = schemaOutput(analyze(sqlite, SCHEMA));
    expect(ok.status).toBe("ok");
    expect(ok.items[0]?.kind).toBe("application/vnd.playground.tree+json");
    const bad = schemaOutput(analyze(sqlite, `${SCHEMA}create table t (a`));
    expect(bad.status).toBe("error");
    expect(bad.items).toHaveLength(1);
    expect(bad.items[0]?.kind).toBe("application/vnd.playground.diagnostics+json");
    const [problem] = (bad.items[0]?.data ?? []) as { severity: number; message: string }[];
    expect(problem?.severity).toBe(1);
    expect(problem?.message).not.toBe("");
    expect(schemaOutput(analyze(sqlite, "select * from nowhere;")).status).toBe("error");
    expect(schemaOutput(analyze(sqlite, "")).status).toBe("ok");
  });

  test("foreign keys make a diagram above the tree", () => {
    const { items } = schemaOutput(
      analyze(
        sqlite,
        `create table line (n int, part int references Line (n), a int, b, foreign key (a, b) references pair, foreign key (n) references gone);
        create table pair (a int, b varchar(9), primary key (a, b));`,
      ),
    );
    expect(items.map(({ kind }) => kind)).toEqual([
      "application/vnd.playground.graph+json",
      "application/vnd.playground.tree+json",
    ]);
    const graph = items[0]?.data as { nodes: { label: string }[]; edges: unknown[] } | undefined;
    expect(graph?.nodes[1]?.label).toBe("pair\n  a  INT         PK\n  b  varchar(9)  PK");
    // A table that does not exist has no node, so nothing leads there.
    expect(graph?.edges).toEqual([
      { from: "main.line", to: "main.line", label: "part" },
      { from: "main.line", to: "main.pair", label: "a, b" },
    ]);
  });

  test("the schema so far", () => {
    const analysis = analyze(sqlite, SCHEMA);
    expect([...schemaAt(analysis, 0).keys()]).toEqual([]);
    expect([...schemaAt(analysis, SCHEMA.indexOf("CREATE TABLE orders")).keys()]).toEqual([
      "table:users",
    ]);
  });

  test("a virtual table, not the shadow tables it keeps its data in", () => {
    const analysis = analyze(
      sqlite,
      "create virtual table d using fts5(body); create virtual table r using rtree(id, x0, x1);",
    );
    expect([...analysis.schema.keys()]).toEqual(["table:d", "table:r"]);
    expect(analysis.schema.get("table:d")?.columns.map((c) => c.name)).toEqual(["body"]);
  });

  test("a renamed table keeps its statement", () => {
    const text = "create table a (x);\nalter table a rename to b;";
    const analysis = analyze(sqlite, text);
    const b = analysis.schema.get("table:b");
    expect(text.slice(b?.start, b?.end)).toBe("create table a (x);");
  });
});

describe("a site's own databases", () => {
  let databases: Map<string, Uint8Array>;
  beforeAll(() => {
    const db = new sqlite.oo1.DB(":memory:");
    db.exec("create table users (nick text); insert into users values ('ada');");
    databases = new Map([["shop", sqlite.capi.sqlite3_js_db_export(db)]]);
    db.close();
  });
  const analysis = (text: string) => analyze(sqlite, text, databases);

  test("an attached one is a copy, and gone with its connection", () => {
    for (const nick of ["eve", "eve"]) {
      const db = new Connection(sqlite);
      db.attach(databases.get("shop") ?? new Uint8Array(), "AS s");
      expect(db.rows("select nick from users")).toEqual([["ada"]]);
      db.exec(`create table s.t as select 1; update s.users set nick = '${nick}'`);
      expect(db.rows("select nick from users")).toEqual([[nick]]);
      db.close();
    }
  });

  test("statements prepare against its tables, and its name tells it from the script's", () => {
    const text = `${SCHEMA}attach 'shop' as s; select name, nick from main.users, s.users; detach s;`;
    const found = analysis(text);
    expect(found.problems).toEqual([]);
    expect([...schemaAt(found, text.indexOf(" detach")).keys()]).toContain("s.table:users");
    expect([...found.schema.keys()]).toEqual(["table:users", "table:orders"]);
    expect(hover(found, text.indexOf("nick"))).toBe("**column** `users.nick`: TEXT");
    expect(hover(found, text.indexOf("s.users") + 3)).toContain("`nick`");
    expect(hover(found, text.indexOf("s.users"))).toContain("**database** `s`");
  });

  test("a file that is not there is a problem that lists those there are", () => {
    expect(analysis("attach 'shpo' as s;").problems.map((p) => p.message)).toEqual([
      "no such database: shpo. This playground has shop",
    ]);
    expect(analyze(sqlite, "attach 'shop' as s;").problems[0]?.message).toMatch(/only for/);
  });

  test("completion offers it after ATTACH, then its tables", () => {
    const labels = (text: string, offset = text.length) =>
      complete(analysis(text), offset, ["shop"]).map((c) => c.label);
    expect(labels("ATTACH ")).toEqual(["'shop'"]);
    expect(labels("ATTACH DATABASE 'sh' AS s", 19)).toEqual(["shop"]);
    expect(labels("attach 'shop' as s; select * from s.")).toEqual(["users"]);
    expect(labels("attach 'shop' as s; select * from ")).toContain("s");
  });

  test("the schema output has a tree for each", () => {
    const names = (text: string) =>
      schemaOutput(analysis(text)).items.map((i) => (i.data as { label: string }).label);
    expect(names("attach 'shop' as s;")).toEqual(["s"]);
    expect(names(`${SCHEMA}attach 'shop' as s;`)).toEqual(["main", "s"]);
    expect(names("")).toEqual(["main (no tables yet)"]);
  });
});

test("a definition is the name in the statement that creates it", () => {
  const text = `create table log (day date, date text, log text);
create view days as select day from log;
alter table log add column late int;
select l.date, late, log, day from log l; select * from days;`;
  const found = analyze(sqlite, text);
  /** The line that the name `skip` after the needle leads to, from its place on. */
  const leads = (needle: string, skip: number) =>
    definition(found, text.indexOf(needle) + skip).map(
      ({ start }) => text.slice(start).split("\n")[0],
    );
  expect(leads("l.date", 2)).toEqual(["date text, log text);"]);
  expect(leads("day from log l", 0)).toEqual(["day date, date text, log text);"]);
  expect(leads(" days;", 1)).toEqual(["days as select day from log;"]);
  const log = ["log (day date, date text, log text);"];
  expect(leads("log l;", 0)).toEqual(log);
  expect(leads(" late,", 1)).toEqual(log);
  expect(leads("select l", 0)).toEqual([]);
});

describe("hover", () => {
  const at = (text: string, needle: string, nth = 0) => {
    let i = -1;
    for (let k = 0; k <= nth; k++) i = text.indexOf(needle, i + 1);
    return i + 1;
  };

  test("a table lists its columns with their types", () => {
    const text = `${SCHEMA}select * from users;`;
    const h = hover(analyze(sqlite, text), at(text, "users", 1));
    expect(h).toContain("**table** `users`");
    expect(h).toContain("`name`: TEXT, not null, default 'x'");
  });

  test("a column shows its declared type, through an alias", () => {
    const text = `${SCHEMA}select u.name from users u;`;
    expect(hover(analyze(sqlite, text), at(text, "name", 1))).toBe(
      "**column** `users.name`: TEXT, not null, default 'x'",
    );
  });

  test("an unqualified column in the statement's tables", () => {
    const text = `${SCHEMA}select total from orders;`;
    expect(hover(analyze(sqlite, text), at(text, "total", 1))).toBe(
      "**column** `orders.total`: REAL",
    );
  });

  test("nothing for what is not a name from the schema", () => {
    const text = `${SCHEMA}select 1 from users;`;
    expect(hover(analyze(sqlite, text), at(text, "select", 2))).toBeNull();
  });
});

describe("completion", () => {
  const labels = (text: string, offset = text.length) =>
    complete(analyze(sqlite, text), offset).map((c) => c.label);

  test("keywords, functions and the tables so far", () => {
    const l = labels(`${SCHEMA}SEL`);
    expect(l).toContain("SELECT");
    expect(l).toContain("count");
    expect(l).toContain("users");
  });

  test("the extensions the build has: FTS5, R-tree, percentiles", () => {
    expect(labels("create virtual table t using ft")).toContain("fts5");
    expect(labels("create virtual table t using rt")).toContain("rtree");
    expect(labels("select med")).toContain("median");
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
      { alias: "o", table: "orders", database: "main" },
      { alias: "users", table: "users" },
    ]);
  });
});
