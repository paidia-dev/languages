import { expect, test } from "vitest";
import { hinting } from "./hint.ts";

test("only the error about a module that is not there says what there is", () => {
  const posted: unknown[] = [];
  const host = hinting(
    { post: (message) => posted.push(JSON.parse(message)), listen: () => {} },
    "This playground has preact.",
  );
  const send = (method: string, diagnostics: object[]) =>
    host.post(JSON.stringify({ method, params: { uri: "u", diagnostics } }));
  const lost = { code: 2307, message: "Cannot find module 'lodash'." };
  const other = { code: 2322, message: "Type 'string' is not … 2307" };
  send("textDocument/publishDiagnostics", [lost, other]);
  send("other", [lost]);
  host.post('{"id":2307,"result":null}');
  expect(posted).toEqual([
    {
      method: "textDocument/publishDiagnostics",
      params: {
        uri: "u",
        diagnostics: [
          { ...lost, message: "Cannot find module 'lodash'.\nThis playground has preact." },
          other,
        ],
      },
    },
    { method: "other", params: { uri: "u", diagnostics: [lost] } },
    { id: 2307, result: null },
  ]);
});
