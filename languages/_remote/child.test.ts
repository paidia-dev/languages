import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { frames } from "./child.ts";
import { TOO_LONG } from "./messages.ts";

const frame = (body: string) => `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;

/** The messages read from `text`, given in chunks of `chunk` bytes. */
function read(text: string, most: number, chunk = 7): string[] {
  const messages: string[] = [];
  const push = frames(most, (message) => messages.push(message));
  const bytes = Buffer.from(text);
  for (let i = 0; i < bytes.length; i += chunk) push(bytes.subarray(i, i + chunk));
  return messages;
}

describe("frames", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  test("reads messages whatever the chunks, other headers too", () => {
    const text = `Content-Type: x\r\n${frame('{"a":"é"}')}${frame("{}")}`;
    for (const chunk of [1, 7, 1000]) expect(read(text, 100, chunk)).toEqual(['{"a":"é"}', "{}"]);
  });

  test("an answer over the limit becomes an error, and the next message is read", () => {
    const long = `{"jsonrpc":"2.0","id":-7,"result":"${"x".repeat(20_000)}"}`;
    const [error, next] = read(frame(long) + frame("{}"), 10_000);
    expect(JSON.parse(error ?? "")).toMatchObject({ id: -7, error: { code: -32603 } });
    expect(next).toBe("{}");
  });

  test.each([
    ["before", (d: string) => `{"uri":"file:///work/a.v","version":3,"diagnostics":${d}}`],
    ["after", (d: string) => `{"diagnostics":${d},"uri":"file:///work/a.v","version":3}`],
  ])("diagnostics over the limit become one, with the document's name %s them", (_, params) => {
    const list = JSON.stringify([{ message: "x".repeat(30_000) }]);
    const long = `{"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":${params(list)}}`;
    const [message] = read(frame(long), 10_000, 5000);
    expect(JSON.parse(message ?? "")).toMatchObject({
      method: "textDocument/publishDiagnostics",
      params: {
        uri: "file:///work/a.v",
        version: 3,
        diagnostics: [{ severity: 1, code: TOO_LONG }],
      },
    });
  });

  test("another notification over the limit is left out", () => {
    expect(read(frame(`{"method":"x","params":"${"x".repeat(20_000)}"}`), 10_000)).toEqual([]);
  });
});
