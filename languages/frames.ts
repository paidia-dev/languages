/**
 * The steps of a program that has variables (trace.ts): statement by statement, with what is in them after each. The
 * state has a group for the program's own, and one for each call under way, the innermost last.
 *
 * The interpreter says so at each place that the program comes to, in a text of lines, their fields with a tab between
 * them. The first line is the place, then come the program and its calls, each with its variables below it:
 *
 *     <line, from 1> <1 if what stands there has begun already> <how many calls are left out>
 *       <a number for the call> <the function>
 *     <variable> <its value> <what there is to say of it> <which object it is, if that can change>
 *       <how many values are written in it, if it holds others> <the number of the first, if not 0; `-`: they have none>
 *
 * A call's line starts with a tab. The calls that are left out lie between the program and the first call. Line 0 is
 * no place: the program ends, or waits.
 */
import {
  type Item,
  MAX_STATE_NAME_LENGTH,
  MAX_STATE_VALUE_LENGTH,
  type StateCell,
  type StateGroup,
} from "@paidia/protocol";
import { stateChanges } from "@paidia/worker";
import { cut, type Place, type Printed, Recorder } from "./trace.ts";

/** The variables of one call that are shown. */
const MAX_VARIABLES = 100;

/** Whose variable an object was found in first. */
interface Owner {
  call: string;
  name: string;
}

export class Frames {
  readonly #recorder = new Recorder();
  readonly #placeOf: (line: number) => Place | undefined;
  /** Each call as it was told last: a generator that goes on is not new. */
  readonly #before = new Map<string, StateGroup>();

  /** `placeOf` gives what stands on a line, from 1: nothing for a line that is hidden. */
  constructor(placeOf: (line: number) => Place | undefined) {
    this.#placeOf = placeOf;
  }

  /** The program is at a place. Gives whether it goes on: there is room for another step. */
  tell(moment: string): boolean {
    const [head = "", ...lines] = moment.split("\n");
    const [line = 0, isBegun, left = 0] = head.split("\t").map(Number);
    const place = this.#placeOf(line);
    // What has begun was a step then, and is one again if it changes something.
    this.#recorder.at(place && (isBegun ? { ...place, isQuiet: true } : place), [
      ...this.#groups(lines, left),
    ]);
    return !this.#recorder.isFull;
  }

  print(stream: Printed["stream"], text: string): void {
    this.#recorder.print(stream, text);
  }

  show(...given: Parameters<Recorder["show"]>): void {
    this.#recorder.show(...given);
  }

  /** The output, as `Recorder` gives it. */
  items(said: readonly Item[], kinds: readonly string[]): Item[] {
    return this.#recorder.items(said, kinds);
  }

  #groups(lines: readonly string[], left: number): StateGroup[] {
    const groups: StateGroup[] = [];
    const owners = new Map<string, Owner>();
    const calls: { id: string; group: StateGroup }[] = [];
    for (const line of lines) {
      const [first = "", ...rest] = line.split("\t");
      if (!first) {
        const [id = "", title = ""] = rest;
        calls.push({ id, group: { title: cut(title, MAX_STATE_NAME_LENGTH), cells: [] } });
        continue;
      }
      const { title = "", cells = [] } = calls.at(-1)?.group ?? {};
      cells.push(cellOf(first, rest, title, owners));
    }
    for (const [i, { id, group }] of calls.entries()) {
      // The program without a variable says nothing.
      if (i > 0 || group.cells.length > 0) groups.push(this.#changed(id, group));
      if (i === 0 && left > 0) groups.push({ title: `… ${left} more`, cells: [] });
    }
    return groups;
  }

  #changed(id: string, { title = "", cells }: StateGroup): StateGroup {
    const rest = cells.length - MAX_VARIABLES;
    const group = { title, cells: cells.slice(0, MAX_VARIABLES) };
    const [changed = group] = stateChanges([group], [this.#before.get(id) ?? { title, cells: [] }]);
    this.#before.set(id, group);
    return rest > 0 ? { title, cells: [...changed.cells, { value: `… ${rest} more` }] } : changed;
  }
}

/** A variable, and whose value it has too if that can change. */
function cellOf(
  name: string,
  [value = "", said = "", object = "", count = "", first = ""]: readonly string[],
  call: string,
  owners: Map<string, Owner>,
): StateCell {
  const owner = owners.get(object);
  if (object && !owner) owners.set(object, { call, name });
  const note = owner ? `same as ${nameOf(owner, call, name)}` : said;
  return {
    name: cut(name, MAX_STATE_NAME_LENGTH),
    value: cut(value, MAX_STATE_VALUE_LENGTH),
    ...(count ? { count: Number(count) } : {}),
    ...(first ? { first: first === "-" ? null : Number(first) } : {}),
    ...(note ? { note: cut(note, MAX_STATE_NAME_LENGTH) } : {}),
  };
}

/** The variable of another call, as one of `call` names it: with the call if the name alone would not do. */
const nameOf = (owner: Owner, call: string, name: string) =>
  owner.name === name && owner.call !== call ? `${name} of ${owner.call}` : owner.name;
