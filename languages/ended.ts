import type { Item } from "@paidia/protocol";

/**
 * How a program ended, where neither it nor its language says so: one sentence for every language.
 * `what` ended, if not the reader's program: the tool that runs it. Go's runner prints `exit status 3`
 * of its own, and that stays as Go has it.
 */
export const endedWith = (status: number | string, what = "The program"): string =>
  `${what} ended with exit status ${status}.`;

/** What a package says of how a run ended. The `id` keeps it apart from a line that the program left open. */
export const ending = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text },
});

/** What an assembly language says of a program without one. */
export const NO_INSTRUCTION = "There is no instruction to start at.";

const NO_INPUT = "The program runs without input.\n";

/**
 * For a language that cannot ask the reader for a line: what it calls when a program finds its input at the
 * end. The first call of a run without an input text says so, once, as an item of its own, which
 * a prompt that has no line end does not run into. With a text there is nothing to say: it was read.
 */
export function withoutInput({
  stdin,
  emit,
}: {
  stdin?: string | undefined;
  emit(items: Item[]): unknown;
}): () => void {
  let said = (stdin ?? "") !== "";
  return () => {
    if (said) return;
    said = true;
    emit([{ kind: "text/x-ansi", id: "no-input", data: { stream: "stderr", text: NO_INPUT } }]);
  };
}

/** The same of a file of Emscripten's file system, the input of the program: `atEnd` when a read gets nothing. */
export function watchInput(fs: object, path: string, atEnd: () => void): void {
  type Read = (...given: unknown[]) => number;
  const { node } = (
    fs as { lookupPath(path: string): { node: { stream_ops: { read: Read } } } }
  ).lookupPath(path);
  const { read } = node.stream_ops;
  node.stream_ops = {
    ...node.stream_ops,
    read(...given) {
      const got = read(...given);
      if (got === 0) atEnd();
      return got;
    },
  };
}
