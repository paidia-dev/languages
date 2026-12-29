/**
 * The worker of the Cedar package: Cedar's own language server for the editor, its authorizer and its
 * validator for the outputs (engine.ts). A policy always ends, so one worker does both.
 */
import type { Item, Range } from "@paidia/protocol";
import {
  type Diagnostic,
  type ProduceContext,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { type Answer, withoutNulls } from "../answers.ts";
import { inFile } from "../beside.ts";
import { Checks, type Verdict } from "../checks.ts";
import { Columns } from "../columns.ts";
import { type Cell, code, note } from "../show.ts";
import { Text } from "../text.ts";
import { type Cedar, type Fault, loadCedar, type Request } from "./engine.ts";
import { readWorld, request, words, type World, written } from "./world.ts";

let cedar: Cedar;

/** A fault and those that came with it. */
const each = (fault: Fault): Fault[] => [fault, ...fault.related.flatMap(each)];

/** What is wrong with the policies: their syntax, or else what the schema says of them. */
function faults(text: string, schema: string | undefined): Fault[] {
  const policies = { staticPolicies: text };
  const read = cedar.checkParsePolicySet(policies);
  if (read.type === "failure") return read.errors.flatMap(each);
  if (schema === undefined) return [];
  const checked = cedar.validate({ schema, policies, validationSettings: { mode: "strict" } });
  if (checked.type === "failure") return checked.errors.flatMap(each);
  const { validationErrors: errors, validationWarnings: warnings } = checked;
  // A policy with an error often gets a warning that only follows from it.
  const others = warnings.filter((w) => !errors.some((e) => e.policyId === w.policyId));
  return [...errors, ...others].flatMap(({ error }) => each(error));
}

/** The mistakes in the page's files, and in the policies: with `schema`, also those that it finds. */
function problems(document: TextDocument, world: World, schema?: string): Diagnostic[] {
  const text = new Text(document.text);
  const place = ({ start, end }: { start: number; end: number }): Range =>
    text.range(text.fromBytes(start), text.fromBytes(end));
  return [
    ...[...world.mistakes].map(([name, all]) => inFile(document, name, /(?!)/, all, "cedar")),
    ...faults(document.text, schema).map(
      (fault): Diagnostic => ({
        range: place(fault.sourceLocations[0] ?? { start: 0, end: 0 }),
        severity: fault.severity === "warning" ? 2 : 1,
        source: "cedar",
        message: words(fault),
      }),
    ),
  ];
}

interface Policy {
  /** Its `@id`, as Cedar's command line has it, or its number. */
  id: string;
  /** What to call it in a sentence. */
  name: string;
  effect: string;
  text: string;
  range: Range;
}

/** The policies of a text without mistakes, with their places. */
function policiesOf(document: TextDocument): Policy[] {
  const text = new Text(document.text);
  // Without its comments: one may hold the text of a policy.
  const bare = document.text.replace(/"(?:[^"\\]|\\.)*"|\/\/.*/g, (found) =>
    found.startsWith("/") ? " ".repeat(found.length) : found,
  );
  const parts = cedar.policySetTextToParts(document.text);
  let end = 0;
  return (parts.type === "success" ? parts.policies : []).map((policy, number) => {
    let start = document.text.indexOf(policy, end);
    while (bare[start] === " ") start = document.text.indexOf(policy, start + 1);
    end = start + policy.length;
    const range = text.range(start, end);
    const line = range.start.line - document.firstLine + 1;
    const read = cedar.policyToJson(policy);
    const { effect, annotations } =
      read.type === "success" ? read.json : { effect: "", annotations: {} };
    const id = annotations?.["id"];
    const name = id ? `“${id}”` : line > 0 ? `the policy on line ${line}` : "a policy of the page";
    return { id: id ?? `policy${number}`, name, effect, text: policy, range };
  });
}

interface Decided {
  decision: "allow" | "deny" | "invalid";
  /** The names of the policies that decided, and what else led to it. */
  why: string;
  /** The policies that decided. */
  by: Policy[];
  /** The first of them, or the first that could not be read for this request. */
  range: Range | null;
}

function decide(text: string, policies: Policy[], world: World, asked: Request): Decided {
  const { schema, entities } = world;
  const answer = cedar.isAuthorized({
    ...asked,
    schema,
    validateRequest: schema !== undefined,
    policies: { staticPolicies: text },
    entities,
  });
  if (answer.type === "failure")
    return { decision: "invalid", why: answer.errors.map(words).join("\n"), by: [], range: null };
  const { decision, diagnostics } = answer.response;
  const policy = (id: string) => policies[Number(id.replace("policy", ""))] as Policy;
  const by = diagnostics.reason.map(policy);
  const failed = diagnostics.errors.map(({ policyId, error }) => ({
    ...policy(policyId),
    why: words({ ...error, help: null, sourceLocations: [] }),
  }));
  const names = new Intl.ListFormat("en").format(by.map(({ name }) => name));
  const why = [
    names || "no policy permits it",
    ...failed.map(({ name, why }) => `${name} does not count: ${why}`),
  ].join("; ");
  return { decision, why, by, range: [...by, ...failed][0]?.range ?? null };
}

/** A value of an entity as a policy writes it. */
function value(json: unknown): string {
  if (Array.isArray(json)) return `[${json.map(value).join(", ")}]`;
  if (typeof json !== "object" || json === null) return JSON.stringify(json);
  const { __entity, __extn, ...rest } = json as Record<string, never>;
  if (__entity) return written(__entity);
  if (__extn) {
    const { fn, arg, args = [arg] } = __extn as { fn: string; arg?: unknown; args?: unknown[] };
    return `${fn}(${args.map(value).join(", ")})`;
  }
  return `{${Object.entries(rest).map(([name, part]) => `${name}: ${value(part)}`)}}`;
}

/** The entities: an edge for each parent, and for each attribute that is an entity. */
function drawn({ entities }: World): Item {
  const nodes = new Map(entities.map(({ uid }) => [written(uid), [written(uid)]]));
  const edges = entities.flatMap(({ uid, attrs, parents }) => {
    const from = written(uid);
    const told = Object.entries(attrs).flatMap(([label, json]) => {
      const all = [json].flat().map(value);
      if (all.length > 0 && all.every((to) => nodes.has(to)))
        return all.map((to) => ({ from, to, label }));
      nodes.get(from)?.push(`${label}: ${value(json)}`);
      return [];
    });
    return [...told, ...parents.map((parent) => ({ from, to: written(parent), label: "in" }))];
  });
  return {
    kind: "application/vnd.playground.graph+json",
    data: {
      nodes: [...nodes].map(([id, lines]) => ({ id, label: lines.join("\n") })),
      edges: edges.filter(({ to }) => nodes.has(to)),
      layout: "layered",
    },
  };
}

const table = (columns: string[], rows: Cell[][], ranges: (Range | null)[]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns, rows, ranges },
});

const mistakes = (data: Diagnostic[]): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data,
});

/** The items, and after them all that is wrong with the policies and the files. */
function answer({ document }: ProduceContext, world: World, items: Item[]) {
  const wrong = problems(document, world, world.schema);
  return {
    status: wrong.some(({ severity }) => severity === 1) ? ("error" as const) : ("ok" as const),
    items: wrong.length > 0 ? [...items, mistakes(wrong)] : items,
  };
}

/** What `make` gives for policies and files that can be read, and what the schema says of them. */
function sound(ctx: ProduceContext, make: (policies: Policy[], world: World) => Item[]) {
  const world = readWorld(cedar, ctx.document.files);
  const unread = problems(ctx.document, world).length > 0;
  return answer(ctx, world, unread ? [] : make(policiesOf(ctx.document), world));
}

/** The schema that the editor's questions are about. */
const schemaOf = ({ files }: TextDocument) => readWorld(cedar, files).schema;

/** A test in the form of `cedar run-tests`. What may be missing there is not compared. */
interface Test {
  name?: string;
  request: unknown;
  entities?: World["entities"] | string;
  decision: "allow" | "deny";
  /** Policies that must be among those that decided. */
  reason?: string[];
}

function judged({ decision, reason = [] }: Test, got: Decided): Omit<Verdict, "name"> {
  const why = got.by.length > 0 ? `decided by ${got.why}` : got.why;
  if (got.decision !== decision)
    return { ok: false, message: why, expected: decision, got: got.decision };
  const missing = reason.filter((id) => !got.by.some((policy) => policy.id === id));
  if (missing.length === 0) return { ok: true };
  return { ok: false, message: `${missing.join(", ")} did not decide: ${why}` };
}

const server = (): Server => ({
  name: "cedar",
  version: cedar.getCedarVersion(),
  capabilities: {
    completionProvider: { triggerCharacters: ["."] },
    codeActionProvider: { codeActionKinds: ["quickfix"] },
  },
  diagnose: (document) => {
    const world = readWorld(cedar, document.files);
    return problems(document, world, world.schema);
  },
  hover: (document, position) => {
    const { text } = document;
    const { line, character } = new Columns(text).toCharacters(position);
    const found = cedar.hover(text, line, character, schemaOf(document));
    return found
      ? (JSON.parse(found) as { contents: { value: string } }).contents.value.trim()
      : null;
  },
  /** The server answers at the start of a word, not inside one. */
  completion: (document, position) => {
    const { text } = document;
    const before = (text.split("\n")[position.line] ?? "").slice(0, position.character);
    const start = { ...position, character: before.replace(/\w+$/, "").length };
    const { line, character } = new Columns(text).toCharacters(start);
    const found = cedar.completions(text, line, character, schemaOf(document));
    return withoutNulls(JSON.parse(found ?? "[]"));
  },
  requests: {
    "textDocument/formatting": ({ options }, _signal, document) => {
      if (!document) return null;
      const { text } = document;
      const { tabSize: indentWidth } = options;
      const made = cedar.formatPolicies({ policyText: text, lineWidth: 80, indentWidth });
      if (made.type === "failure" || made.formatted_policy === text) return [];
      return [{ range: new Text(text).range(0, text.length), newText: made.formatted_policy }];
    },
    "textDocument/codeAction": ({ range }, _signal, document) => {
      if (!document) return null;
      const { uri, text } = document;
      const found = cedar.fixes(uri, text, schemaOf(document)) ?? "[]";
      const columns = new Columns(text);
      const fixes = JSON.parse(found, (key, given) =>
        key === "start" || key === "end" ? columns.toUnits(given) : given,
      ) as (NonNullable<Answer<"textDocument/codeAction">>[number] & {
        diagnostics: Diagnostic[];
      })[];
      const near = (d: Diagnostic) =>
        d.range.start.line <= range.end.line && range.start.line <= d.range.end.line;
      return fixes.filter(({ diagnostics }) => diagnostics.some(near));
    },
  },
  produce: {
    decisions: (ctx) =>
      sound(ctx, (policies, world) => {
        const { requests } = world;
        if (requests.length === 0) return [note("The page has no requests.json to decide on.")];
        const contexts = requests.some(({ context }) => Object.keys(context).length > 0);
        const decided = requests.map((asked) => decide(ctx.document.text, policies, world, asked));
        const columns = ["Decision", "Principal", "Action", "Resource"];
        const rows = requests.map(({ principal, action, resource, context }, at) => [
          decided[at]?.decision ?? "",
          ...[principal, action, resource].map(written),
          ...(contexts ? [value(context).replace("{}", "")] : []),
          decided[at]?.why ?? "",
        ]);
        const ranges = decided.map(({ range }) => range);
        return [table([...columns, ...(contexts ? ["Context"] : []), "Decided by"], rows, ranges)];
      }),
    policies: (ctx) =>
      sound(ctx, (policies, { schema }) => {
        if (schema === undefined)
          return [note("The page has no schema.cedarschema to check the policies with.")];
        const rows = policies.map(({ name, effect, text }) => {
          const none: string[] = [];
          const { principals, actions, resources } = {
            ...{ principals: none, actions: none, resources: none },
            ...cedar.getValidRequestEnvsPolicy(text, schema),
          };
          const applies = [principals, actions, resources].map((all) => all.sort().join(", "));
          return [name, effect, ...applies.map((all) => all || "none")];
        });
        const ranges = policies.map(({ range }) => range);
        const agree = faults(ctx.document.text, schema).length === 0;
        return [
          table(["Policy", "Effect", "Principals", "Actions", "Resources"], rows, ranges),
          ...(agree ? [note("The policies agree with the schema.")] : []),
        ];
      }),
    entities: (ctx) => {
      const world = readWorld(cedar, ctx.document.files);
      const schema = world.schema === undefined ? [] : [code("cedar", world.schema)];
      return answer(ctx, world, [drawn(world), ...schema]);
    },
    check: (ctx) =>
      sound(ctx, (policies, world) => {
        if (ctx.tests === undefined) return [];
        const checks = new Checks(ctx);
        try {
          for (const test of JSON.parse(ctx.tests) as Test[]) {
            const name = test.name ?? `Test ${checks.verdicts.length + 1}`;
            checks.begin(name);
            const entities = Array.isArray(test.entities) ? test.entities : world.entities;
            const asked = request(test.request);
            const got = decide(ctx.document.text, policies, { ...world, entities }, asked);
            checks.add({ name, ...judged(test, got) });
          }
        } catch (error) {
          checks.add({ name: "tests", ok: false, message: (error as Error).message });
        }
        checks.close("tests.json");
        return [];
      }),
  },
});

serve(
  loadCedar().then((loaded) => {
    cedar = loaded;
    return server();
  }),
);
