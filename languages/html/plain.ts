/**
 * The services' completions for an editor that takes no snippets, as the framework's: it puts in a
 * snippet's text and the cursor behind it, so that `class=""` and `rotate()` have what is typed next
 * outside of them. Here each ends where the first thing to fill in stands: `class=`, `rotate(`.
 */
import type { CompletionItem } from "@paidia/worker";

/** What a service gives, as far as it is read here. */
interface Given {
  label: string;
  textEdit?: object | undefined;
  insertTextFormat?: number | undefined;
}
/** LSP's name of a snippet. */
const SNIPPET = 2;

export function plain(items: readonly Given[]): CompletionItem[] {
  return items.flatMap(({ insertTextFormat, ...item }) => {
    const edit = item.textEdit as { newText: string } | undefined;
    const hole = edit?.newText.search(/\$\{?\d/) ?? -1;
    if (insertTextFormat !== SNIPPET || !edit || hole < 0) return [item as CompletionItem];
    // A quotation mark that is alone would take in what follows: the reader types it.
    const newText = edit.newText.slice(0, hole).replace(/["']$/, "");
    // Nothing is left of `$0</p>`, which is offered again after `</`.
    return newText ? [{ ...item, textEdit: { ...edit, newText } } as CompletionItem] : [];
  });
}
