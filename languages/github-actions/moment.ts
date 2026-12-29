/** The event that a page or its reader names, what is known of it, and whether it starts the workflow. */
import type { EventsConfig } from "@actions/workflow-parser/model/workflow-template";
import type { Contexts } from "./known.ts";

/** The parameters of the outputs. An empty text stands for what fits the workflow. */
export interface Args {
  event?: string;
  ref?: string;
}

export interface Moment {
  event: string;
  /** `a push to main`. */
  words: string;
  /** Why it does not start the workflow, as a sentence. */
  not?: string;
  /** The filters that only GitHub can judge: `paths: src/**`. */
  filters: string[];
  contexts: Contexts;
}

type Filters = Record<string, string[] | undefined>;
type Inputs = { inputs?: Record<string, { default?: unknown }> };

/** The events that run on the merge of a pull request. */
const MERGES = ["pull_request", "pull_request_review", "pull_request_review_comment"];
/** The events that run on something that they do not name. All others run on a branch. */
const ELSEWHERE = ["pull_request_target", "merge_group", "deployment", "deployment_status"];

/** What makes a filter more than a name. */
const PATTERN = /[*?+[!]/;

/** Whether the filters of a push let `name` through: yes, no, or the filter that GitHub has to ask. */
function passes(push: Filters, kind: "branches" | "tags", name: string): boolean | string {
  const only = push[kind];
  const list = only ?? push[`${kind}-ignore`];
  // A push that names tags alone is not about branches, and the other way round.
  const other = kind === "tags" ? "branches" : "tags";
  if (!list) return !(push[other] || push[`${other}-ignore`]);
  if (list.includes(name) && !list.some((filter) => filter.startsWith("!"))) return list === only;
  if (list.some((filter) => PATTERN.test(filter)))
    return `${only ? kind : `${kind}-ignore`}: ${list.join(", ")}`;
  return list !== only;
}

export function momentOf(events: EventsConfig, name: string | undefined, args: Args): Moment {
  const names = Object.keys(events);
  const event = args.event?.trim() || names[0] || "push";
  const config = (events[event] ?? {}) as Filters;
  const given = args.ref?.trim() ?? "";
  const github: Contexts[string] = {
    event_name: event,
    head_ref: "",
    base_ref: "",
    ...(name ? { workflow: name } : {}),
  };
  const inputs: Contexts[string] = {};
  const declared = Object.values(events as Record<string, Inputs>);
  // The inputs of another event are empty.
  for (const of of declared) for (const id of Object.keys(of.inputs ?? {})) inputs[id] = "";
  for (const [id, input] of Object.entries((config as Inputs).inputs ?? {}))
    inputs[id] = input?.default;
  const moment: Moment = {
    event,
    words: `the event ${event}`,
    filters: [],
    contexts: { github, inputs },
  };

  if (MERGES.includes(event)) {
    const head = given || "my-change";
    const ref = { ref: "refs/pull/1/merge", ref_name: "1/merge", ref_type: "branch" };
    // GitHub promises the branch's name for `pull_request` alone.
    const named = event === "pull_request" ? head : undefined;
    Object.assign(github, ref, { head_ref: named, base_ref: undefined });
    moment.words = `the event ${event} on pull request 1 from ${head}`;
  } else if (event === "workflow_call" || ELSEWHERE.includes(event)) {
    Object.assign(github, { head_ref: undefined, base_ref: undefined });
    // A workflow that another one calls sees that one's event.
    if (event === "workflow_call") github["event_name"] = undefined;
  } else {
    const has = (kind: string) => Boolean(config[kind] ?? config[`${kind}-ignore`]);
    const onTags = event === "release" || (event === "push" && has("tags") && !has("branches"));
    const tag =
      given.startsWith("refs/tags/") || Boolean(onTags && !given.startsWith("refs/heads/"));
    const [folder, type, kind, usual] = tag
      ? (["tags", "tag", "tags", "v1.0.0"] as const)
      : (["heads", "branch", "branches", "main"] as const);
    const named = event === "push" ? config[kind]?.find((filter) => !PATTERN.test(filter)) : "";
    const short = given.replace(/^refs\/\w+\//, "") || named || usual;
    Object.assign(github, { ref: `refs/${folder}/${short}`, ref_name: short, ref_type: type });
    const on = `the ${type} ${short}`;
    moment.words = event === "push" ? `a push to ${on}` : `the event ${event} on ${on}`;
    const through = event === "push" ? passes(config, kind, short) : true;
    if (typeof through === "string") moment.filters.push(through);
    else if (!through)
      moment.not = `A push to ${on} does not start this workflow: its filters leave it out.`;
  }
  if (!names.includes(event))
    moment.not = `The event ${event} does not start this workflow. Its events: ${names.join(", ")}.`;
  for (const [filter, list] of Object.entries(config))
    if (Array.isArray(list) && !(event === "push" && /^(?:branches|tags)/.test(filter)))
      moment.filters.push(`${filter}: ${list.join(", ")}`);
  return moment;
}
