/**
 * What the policies are asked about: a schema, entities and requests. A page gives them as files beside
 * the code, in the forms that Cedar's command line reads. Without them they are those of a small site for
 * photos (world/). A page with a schema or entities of its own gets none of the site's: they would not fit.
 */
import type { TextDocument } from "@paidia/worker";
import type { Mistake } from "../beside.ts";
import { Text } from "../text.ts";
import type { Cedar, Entity, Fault, Request, Uid } from "./engine.ts";
import entities from "./world/entities.json";
import requests from "./world/requests.json";
import schema from "./world/schema.cedarschema?raw";

export const SCHEMA = "schema.cedarschema";
export const ENTITIES = "entities.json";
export const REQUESTS = "requests.json";

export interface World {
  schema?: string;
  entities: Entity[];
  requests: Request[];
  /** What is wrong with a file, by its name. Its part above is then missing. */
  mistakes: Map<string, Mistake[]>;
}

/** What Cedar says first: which text it read, or the policy by its number. */
const WHERE =
  /^(failed to parse \w+ from string: (error parsing \w+: )?|error during entity deserialization: |for policy `policy\d+`, )/;

/** An error or a warning in words: what is wrong, what was expected, and what helps. */
export const words = ({ message, help, sourceLocations }: Fault): string =>
  [
    [message.replace(WHERE, ""), ...sourceLocations.flatMap(({ label }) => label ?? [])].join(": "),
    ...(help ? [help] : []),
  ].join("\n");

/** An entity as a policy writes it: `User::"alice"`. */
export const written = ({ type, id }: Uid): string => `${type}::${JSON.stringify(id)}`;

/** In a file the name of an entity may stand in an `__entity`. */
const bare = (uid: Uid | { __entity: Uid }): Uid => ("__entity" in uid ? uid.__entity : uid);

function named(text: unknown): Uid {
  const [, type, id] = /^([\w:]+)::("(?:[^"\\]|\\.)*")$/.exec(String(text).trim()) ?? [];
  if (!type || !id) throw new Error(`${text} is no entity: write it as User::"alice"`);
  return { type, id: JSON.parse(id) as string };
}

/** A request in the form of Cedar's command line, where entities are written as in a policy. */
export function request(json: unknown): Request {
  const { principal, action, resource, context = {} } = Object(json) as Partial<Request>;
  return {
    principal: named(principal),
    action: named(action),
    resource: named(resource),
    context,
  };
}

export function readWorld(cedar: Cedar, files: TextDocument["files"]): World {
  const given = (name: string) => files.find((file) => file.name === name)?.text;
  const mistakes: World["mistakes"] = new Map();
  /** What `read` makes of the page's file; undefined if it has none, or one with a mistake. */
  const part = <T>(name: string, read: (text: string) => T): T | undefined => {
    const text = given(name);
    try {
      return text === undefined ? undefined : read(text);
    } catch (error) {
      mistakes.set(name, [{ message: (error as Error).message }]);
      return undefined;
    }
  };
  const accepted = (name: string, text: string, answer: ReturnType<Cedar["checkParseSchema"]>) => {
    if (answer.type === "failure")
      mistakes.set(
        name,
        answer.errors.map((fault) => {
          const [at] = fault.sourceLocations;
          const file = new Text(text);
          const line = at && file.position(file.fromBytes(at.start)).line + 1;
          return { message: words(fault), line };
        }),
      );
    return answer.type === "success";
  };

  const own = given(SCHEMA) !== undefined || given(ENTITIES) !== undefined;
  const typed = own
    ? part(SCHEMA, (text) =>
        accepted(SCHEMA, text, cedar.checkParseSchema(text)) ? text : undefined,
      )
    : schema;
  const known = part(ENTITIES, (text) => {
    const all = JSON.parse(text) as Entity[];
    const answer = cedar.checkParseEntities({ entities: all, schema: typed });
    if (!accepted(ENTITIES, "", answer)) return undefined;
    return all.map((entity) => ({
      ...entity,
      uid: bare(entity.uid),
      parents: entity.parents.map(bare),
    }));
  });
  const asked = part(REQUESTS, (text) => [JSON.parse(text)].flat().map(request));
  return {
    ...(typed === undefined ? {} : { schema: typed }),
    entities: known ?? (own ? [] : (entities as unknown as Entity[])),
    requests: asked ?? (own ? [] : requests.map(request)),
    mistakes,
  };
}
