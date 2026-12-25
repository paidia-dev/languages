/**
 * Natural deduction in deduxit's session document: the formulas in force at a goal, the steps of a
 * rule that takes a formula apart, and a finished proof taken over step by step.
 *
 * An elimination concludes a goal from a formula that the goal does not show: `→E` proves b from
 * a → b and a, for an a of the reader's choice. Its first premise is the formula it takes apart.
 * A proof without detours takes apart only what is a part of an assumption in force, or what a rule
 * without premises gives (the excluded middle), so those are the steps to offer: with them every
 * provable goal has a proof.
 */
import { attempt, call, deduxit, Failure, SETTINGS } from "./wasm.ts";

/** An atom, a constant or a rule's variable by its name, or a connective and what it joins. */
export type Formula = string | Compound;
interface Compound {
  connective: string;
  parts: Formula[];
}
/** The same in deduxit's documents: a name, or a list of the connective and its parts. */
type Listed = string | readonly Listed[];

const read = (listed: Listed): Formula => {
  if (typeof listed === "string") return listed;
  const [connective, ...parts] = listed;
  return { connective: String(connective), parts: parts.map(read) };
};

interface Judgement {
  formula: [Listed];
}
interface Rule {
  name: string;
  premises?: Judgement[];
  conclusion: Judgement;
}
interface Connective {
  name: string;
  arity: number;
  precedence?: number;
  /** The side on which a chain of it needs no brackets. */
  associativity?: "left" | "right" | "none";
}
interface Node {
  sequent: [[number]];
  rule?: string;
  premises?: number[];
  /** Closed by an assumption in force. */
  hypothesis?: boolean;
  scope?: number;
}

/** As much of the session document as is read here. */
export interface RulesSession {
  calculus: { connectives: Connective[]; variables: { formula: string[] }; rules: Rule[] };
  /** The formulas, each once: a name, or a connective and the numbers of its parts. */
  terms: (string | [string, ...number[]])[];
  /** The assumptions of the statement, then those that a step made, for one premise of it. */
  scopes: { owner?: [node: number, premise: number]; hypotheses?: [[number]][] }[];
  /** A goal's number is its node's. */
  nodes: Node[];
}

type Assignment = Map<string, Formula>;

const same = (a: Formula, b: Formula) => JSON.stringify(a) === JSON.stringify(b);

function formulaOf(session: RulesSession, term: number): Formula {
  const found = session.terms[term] ?? "";
  if (typeof found === "string") return found;
  const [connective, ...parts] = found;
  // A rule writes a constant as its name alone.
  if (parts.length === 0) return connective;
  return { connective, parts: parts.map((part) => formulaOf(session, part)) };
}

const goalOf = (session: RulesSession, node: number): Formula =>
  formulaOf(session, session.nodes[node]?.sequent[0][0] ?? -1);

/** A formula as deduxit writes it, with the brackets it needs. */
export function written(formula: Formula, { connectives }: RulesSession["calculus"]): string {
  /** `side`: where the formula stands in the one around it, if two connectives of a kind chain there. */
  const write = (f: Formula, outer: number, side = false): string => {
    if (typeof f === "string") return f;
    const {
      connective,
      parts: [first = "", second],
    } = f;
    const { precedence = 0, associativity } = connectives.find((c) => c.name === connective) ?? {};
    if (second === undefined) return `${connective}${write(first, precedence, true)}`;
    const left = write(first, precedence, associativity === "left");
    const right = write(second, precedence, associativity === "right");
    const text = `${left} ${connective} ${right}`;
    return precedence < outer || (precedence === outer && !side) ? `(${text})` : text;
  };
  return write(formula, Number.NEGATIVE_INFINITY);
}

/** The formula that a rule's premise or conclusion is an instance of. */
const patternOf = ({ formula: [listed] }: Judgement): Formula => read(listed);

/** Whether the formula is an instance of the pattern; what its variables stand for is noted. */
function matches(
  pattern: Formula,
  formula: Formula,
  assigned: Assignment,
  variables: string[],
): boolean {
  if (typeof pattern === "string") {
    if (!variables.includes(pattern)) return pattern === formula;
    const known = assigned.get(pattern);
    if (known === undefined) assigned.set(pattern, formula);
    return known === undefined || same(known, formula);
  }
  return (
    typeof formula !== "string" &&
    formula.connective === pattern.connective &&
    pattern.parts.every((part, i) => matches(part, formula.parts[i] ?? "", assigned, variables))
  );
}

/** The pattern with what its variables stand for; one that stands for nothing yet stays. */
function instance(pattern: Formula, assigned: Assignment): Formula {
  if (typeof pattern === "string") return assigned.get(pattern) ?? pattern;
  const { connective, parts } = pattern;
  return { connective, parts: parts.map((part) => instance(part, assigned)) };
}

const variablesIn = (pattern: Formula, variables: string[]): string[] =>
  typeof pattern === "string"
    ? variables.filter((v) => v === pattern)
    : [...new Set(pattern.parts.flatMap((part) => variablesIn(part, variables)))];

/** A formula and all its parts, the whole first. */
const partsOf = (formula: Formula): Formula[] =>
  typeof formula === "string" ? [formula] : [formula, ...formula.parts.flatMap(partsOf)];

const once = (formulas: Formula[]): Formula[] => [
  ...new Map(formulas.map((f) => [JSON.stringify(f), f])).values(),
];

/** The assumptions in force at a goal: the statement's, and those of the steps it is under. */
function assumptionsAt(session: RulesSession, goal: number): Formula[] {
  const found: Formula[] = [];
  let scope = session.nodes[goal]?.scope ?? 0;
  for (;;) {
    const { owner, hypotheses = [] } = session.scopes[scope] ?? {};
    found.unshift(...hypotheses.map(([[term]]) => formulaOf(session, term)));
    if (!owner) return found;
    scope = session.nodes[owner[0]]?.scope ?? 0;
  }
}

/** The steps of a rule that needs a formula given, or the formula of which there is none. */
export function eliminations(
  session: RulesSession,
  goal: number,
  name: string,
): { given: Record<string, string>[] } | { missing: string } {
  const { calculus } = session;
  const variables = calculus.variables.formula;
  const rule = calculus.rules.find((r) => r.name === name);
  const [first] = rule?.premises ?? [];
  if (!rule || !first) return { missing: "a formula" };
  const major = patternOf(first);
  const proved = goalOf(session, goal);
  const parts = once(assumptionsAt(session, goal).flatMap(partsOf));
  // What a rule without premises gives of any formula: a ∨ ¬a, of each formula at hand.
  const free = calculus.rules
    .filter((r) => !r.premises?.length)
    .flatMap(({ conclusion }) => {
      const pattern = patternOf(conclusion);
      const [variable, ...more] = variablesIn(pattern, variables);
      if (variable === undefined || more.length > 0) return [];
      return once([...parts, ...partsOf(proved)]).map((part) =>
        instance(pattern, new Map([[variable, part]])),
      );
    });
  const given: Record<string, string>[] = [];
  const goalOnly: Assignment = new Map();
  matches(patternOf(rule.conclusion), proved, goalOnly, variables);
  for (const formula of once([...parts, ...free])) {
    const assigned = new Map(goalOnly);
    if (!matches(major, formula, assigned, variables)) continue;
    given.push(
      Object.fromEntries(
        [...assigned]
          .filter(([variable]) => !goalOnly.has(variable))
          .map(([variable, f]) => [variable, written(f, calculus)]),
      ),
    );
  }
  return given.length > 0
    ? { given }
    : { missing: `a formula ${written(instance(major, goalOnly), calculus)}` };
}

/** What a session's call answers, as much as is read here. */
interface Answer {
  session: unknown;
  view: { goals: { goal: number }[] };
}

/** The step that a session took on a node, as `apply` takes it; none where an assumption closed it. */
function stepOf(session: RulesSession, node: Node): string | undefined {
  const { calculus } = session;
  const variables = calculus.variables.formula;
  const rule = calculus.rules.find((r) => r.name === node.rule);
  if (!rule) return undefined;
  const assigned: Assignment = new Map();
  matches(
    patternOf(rule.conclusion),
    goalOf(session, session.nodes.indexOf(node)),
    assigned,
    variables,
  );
  rule.premises?.forEach((premise, i) => {
    matches(patternOf(premise), goalOf(session, node.premises?.[i] ?? -1), assigned, variables);
  });
  const given = Object.fromEntries(
    [...assigned].map(([name, formula]) => [name, written(formula, calculus)]),
  );
  return JSON.stringify({ rule: rule.name, at: [], given });
}

/**
 * Takes the steps of a finished proof on one of another session's open goals; its rules hold those
 * of the proof. Gives what the last step answers.
 */
export function takeOver(
  session: string,
  goal: number,
  goals: readonly number[],
  proof: RulesSession,
): string {
  let answer = "";
  let current = session;
  let open = new Set(goals);
  const take = (n: number, at: number): void => {
    const node = proof.nodes[n];
    if (!node) return;
    const step = stepOf(proof, node);
    if (step) answer = deduxit.apply("rules", current, at, step, SETTINGS);
    else answer = deduxit.rules_assume(current, at, SETTINGS);
    const next = call<Answer>(() => answer);
    current = JSON.stringify(next.session);
    const before = open;
    open = new Set(next.view.goals.map((g) => g.goal));
    const premises = [...open].filter((g) => !before.has(g)).sort((a, b) => a - b);
    node.premises?.forEach((premise, i) => {
      take(premise, premises[i] ?? -1);
    });
  };
  take(0, goal);
  return answer;
}

/** The calculus with the same rules but the classical one. */
const INTUITIONISTIC: Record<string, string> = {
  NK: "NJ",
  "NK-DNE": "NJ",
  "NK-LEM": "NJ",
  "NK-defined": "NJ-defined",
};

/**
 * Asks deduxit about a statement in the calculus without its classical rule. Its search in a
 * classical calculus argues by contradiction even where nothing asks for it, so what has a proof
 * without is shown that one. Nothing where there is no such calculus.
 */
export function intuitionistically<T>(
  statement: string,
  calculus: string,
  ask: (session: string, goal: number) => string,
): T | undefined {
  const without = INTUITIONISTIC[calculus];
  if (!without) return undefined;
  const answer = attempt(() => {
    const started = call<Answer>(() => deduxit.start("rules", statement, without, SETTINGS));
    return call<T>(() => ask(JSON.stringify(started.session), started.view.goals[0]?.goal ?? 0));
  });
  return answer instanceof Failure ? undefined : answer;
}

/**
 * deduxit's hint for a goal in the calculus without its classical rule; nothing where there is no
 * such calculus. deduxit follows one proof from the first goal of a session down the steps taken: a
 * goal asked of alone may lead back to one above it. So the session that it is asked of has the steps
 * above the goal, down from the last classical one.
 */
export function plainHint<T>(session: RulesSession, goal: number, calculus: string): T | undefined {
  const without = INTUITIONISTIC[calculus];
  if (!without) return undefined;
  const { rules } = call<{ rules: Rule[] }>(() => deduxit.rules_calculus(without));
  const way = [goal];
  for (;;) {
    const above = session.nodes.findIndex((node) => node.premises?.includes(way[0] ?? -1));
    if (!rules.some((rule) => rule.name === session.nodes[above]?.rule)) break;
    way.unshift(above);
  }
  const [top = goal, ...below] = way;
  const statement = JSON.stringify({
    goal: written(goalOf(session, top), session.calculus),
    assumptions: assumptionsAt(session, top).map((f) => written(f, session.calculus)),
  });
  return intuitionistically<T>(statement, calculus, (started, first) => {
    let own = started;
    let at = first;
    let node = session.nodes[top];
    for (const next of below) {
      const step = node && stepOf(session, node);
      const answer = call<Answer & { opened: number[] }>(() =>
        deduxit.apply("rules", own, at, step ?? "", SETTINGS),
      );
      own = JSON.stringify(answer.session);
      at = answer.opened[node?.premises?.indexOf(next) ?? -1] ?? -1;
      node = session.nodes[next];
    }
    return deduxit.hint("rules", own, at, SETTINGS);
  });
}
