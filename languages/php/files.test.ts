import { composeDocument } from "@paidia/core/data";
import { describe, expect, test } from "vitest";
import { likelyFiles, runFiles } from "./files.ts";

const rules = { document: { terminator: "?>" } };
const code = "<?php\nnamespace App;\n";

describe("the files of a run", () => {
  test("the hidden parts are one file and the reader's code another", () => {
    const { text, firstLine } = composeDocument(
      { setup: "<?php\n$a = 1;", prelude: "<?php\n$b = 2;\n", code },
      rules,
    );
    expect(runFiles(text, firstLine, [])).toEqual({
      hidden: { text: "<?php\n$a = 1;\n?>\n<?php\n$b = 2;\n", line: 0 },
      code: { text: code, line: 6 },
    });
  });

  test("a document without hidden parts is the reader's alone", () => {
    expect(runFiles(code, 0, [])).toEqual({ code: { text: code, line: 0 } });
  });

  test("context files come first, and count as lines before the document", () => {
    const context = [{ text: "<?php\n$a = 1;\n" }, { text: "<?php $b = 2;" }];
    expect(runFiles(code, 0, context).hidden).toEqual({
      text: "<?php\n$a = 1;\n?>\n<?php $b = 2;\n",
      line: -5,
    });
    const { text, firstLine } = composeDocument(
      { setup: "<?php $c = 3;", prelude: "", code },
      rules,
    );
    expect(runFiles(text, firstLine, context)).toEqual({
      hidden: { text: "<?php\n$a = 1;\n?>\n<?php $b = 2;\n?>\n<?php $c = 3;\n", line: -5 },
      code: { text: code, line: 2 },
    });
  });

  test("a setup with a closing tag of its own prints none", () => {
    const { text, firstLine } = composeDocument(
      { setup: "<?php $c = 3 ?>", prelude: "", code },
      rules,
    );
    expect(runFiles(text, firstLine, []).hidden?.text).toBe("<?php $c = 3 ?>\n");
  });
});

test("the server takes `<?php` right after a line `?>` for a new file", () => {
  const text = `<?php\n$a = 1;\n?>\n${code}`;
  expect(likelyFiles(text)).toEqual([
    { text: "<?php\n$a = 1;\n?>\n", line: 0 },
    { text: code, line: 3 },
  ]);
  for (const one of [code, "<?php $a = 1; ?>\n<?php $b = 2;", "<?php\n?>\n<p>\n<?php\n"])
    expect(likelyFiles(one)).toEqual([{ text: one, line: 0 }]);
});
