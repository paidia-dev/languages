/** For the checks: what a page shows of the items that a run sent. */
import type { Item } from "@paidia/protocol";

/** An item that replaces another stands in its place, one that is cleared is gone. */
export function shown(sent: Item[]): Item[] {
  const items: Item[] = [];
  for (const item of sent) {
    const at = item.op === undefined ? -1 : items.findIndex((i) => i.id === item.id);
    if (item.op === "clear") items.splice(at, at < 0 ? 0 : 1);
    else if (at < 0) items.push(item);
    else items[at] = item;
  }
  return items;
}
