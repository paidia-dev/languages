/**
 * The language server of `css`: the CSS part (styles.ts) for a whole stylesheet, with the classes and
 * ids of the page it is for. One hint says that the page loads nothing.
 */
import { serve } from "@paidia/worker";
import { Text } from "../text.ts";
import { markupFor } from "./files.ts";
import { selectorsIn } from "./names.ts";
import { CAPABILITIES, editorRequests, reader } from "./requests.ts";
import { loadedBy, NOTHING_LOADED, Styles } from "./styles.ts";

declare const VERSION: string;

const stylesOf = reader(({ text, uri }) => new Styles(text, uri));

serve({
  name: "css",
  version: VERSION,
  features: ["documentContext"],
  capabilities: {
    completionProvider: { triggerCharacters: [":", "-", " ", ".", "#", "@", "(", "/"] },
    ...CAPABILITIES,
  },
  diagnose(document) {
    const { text, files } = document;
    const load = loadedBy(text, files);
    return [
      ...stylesOf(document).diagnose(),
      ...(load
        ? [
            {
              range: new Text(text).range(load.from, load.to),
              severity: 4 as const,
              source: "css",
              message: NOTHING_LOADED,
            },
          ]
        : []),
    ];
  },
  hover: (document, position) => stylesOf(document).hover(position),
  completion: (document, position) =>
    stylesOf(document).completion(position, selectorsIn(markupFor(document.files))),
  requests: editorRequests(stylesOf),
});
