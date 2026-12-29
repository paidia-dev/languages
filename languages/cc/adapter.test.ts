import { describe, expect, it, vi } from "vitest";
import { adapt, PAUSE_MS } from "./adapter.ts";

type Json = Record<string, unknown>;

function connected(place = vi.fn(() => false)) {
  let deliver: (message: string) => void = () => {};
  const received: Json[] = [];
  const close = vi.fn();
  const server = adapt(
    {
      post: (message) => received.push(JSON.parse(message) as Json),
      listen: (handler) => {
        deliver = handler;
      },
    },
    {
      serverInfo: { name: "cpp", version: "23.1.8" },
      main: "main.cpp",
      modules: async (text) => {
        if (text.startsWith("import offline;")) throw new Error("not loaded");
        return text.startsWith("import std;") ? ["-fmodule-file=std=/std.pcm"] : [];
      },
      command: (file, modules) => ["clang++", ...modules, file],
      opened: () => {},
      place,
      close,
    },
  );
  return {
    received,
    close,
    say: (message: Json) => deliver(JSON.stringify({ jsonrpc: "2.0", ...message })),
    next: async () =>
      JSON.parse(await server.next()) as { method: string; params: Json; id?: unknown },
    answer: (message: Json) => server.answer(JSON.stringify(message)),
    restart: server.restart,
  };
}

const uri = "playground:///a/main.cpp";
const file = "file:///a/main/main.cpp";
const open = (text: string) => ({
  method: "textDocument/didOpen",
  params: { textDocument: { uri, languageId: "cpp", version: 1, text } },
});
const change = (version: number, text: string) => ({
  method: "textDocument/didChange",
  params: { textDocument: { uri, version }, contentChanges: [{ text }] },
});

describe("adapt", () => {
  it("gives a document its compile command, again when it imports the standard library", async () => {
    const { say, next } = connected();
    say(open("int x;"));
    const command = (args: string[]) => ({
      settings: {
        compilationDatabaseChanges: {
          "/a/main/main.cpp": { workingDirectory: "/", compilationCommand: args },
        },
      },
    });
    expect((await next()).params).toEqual(command(["clang++", "/a/main/main.cpp"]));
    expect(await next()).toMatchObject({ params: { textDocument: { uri: file } } });
    say(change(2, "import std;"));
    expect((await next()).params).toEqual(
      command(["clang++", "-fmodule-file=std=/std.pcm", "/a/main/main.cpp"]),
    );
  });

  it("serves a document without a module that does not load", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { say, next } = connected();
    say(open("import offline;"));
    expect(JSON.stringify(await next())).toContain('["clang++","/a/main/main.cpp"]');
    expect(await next()).toMatchObject({ method: "textDocument/didOpen" });
  });

  it("sends the last of several changes, and asks for diagnostics after a pause", async () => {
    const { say, next } = connected();
    say(open("a"));
    await next();
    await next();
    say(change(2, "b"));
    say(change(3, "c"));
    say({ id: 1, method: "textDocument/hover", params: { textDocument: { uri } } });
    expect((await next()).params).toEqual({
      textDocument: { uri: file, version: 3 },
      contentChanges: [{ text: "c" }],
      wantDiagnostics: false,
    });
    expect(await next()).toMatchObject({ id: 1, params: { textDocument: { uri: file } } });
    const before = performance.now();
    expect((await next()).params).toEqual({
      textDocument: { uri: file, version: 3 },
      contentChanges: [],
      wantDiagnostics: true,
    });
    expect(performance.now() - before).toBeGreaterThan(PAUSE_MS - 50);
  });

  it("spares clangd a request the host cancelled", async () => {
    const { say, next, received } = connected();
    say({ id: 1, method: "textDocument/hover", params: { textDocument: { uri } } });
    say({ id: 2, method: "textDocument/hover", params: { textDocument: { uri } } });
    say({ method: "$/cancelRequest", params: { id: 1 } });
    expect((await next()).id).toBe(2);
    expect(received).toMatchObject([{ id: 1, error: { code: -32800 } }]);
  });

  it("offers a name with its declaration beside it", () => {
    const { received, answer } = connected();
    const labelDetails = { detail: "(const char *s)" };
    answer({ id: 1, result: { items: [{ label: "puts", detail: "int", labelDetails }] } });
    answer({ id: 2, result: { items: [{ label: "return", labelDetails: { detail: "" } }] } });
    expect(received.map((m) => (m["result"] as { items: unknown }).items)).toEqual([
      [{ label: "puts", detail: "int puts(const char *s)" }],
      [{ label: "return" }],
    ]);
  });

  it("sets in the body of a statement that a completion puts in", () => {
    const { received, answer } = connected();
    const put = (newText: string) => ({ label: "if", textEdit: { newText } });
    answer({ id: 1, result: { items: [put("if ($1) {\n$0\n}")] } });
    expect(received).toMatchObject([{ result: { items: [put("if ($1) {\n\t$0\n}")] } }]);
  });

  it("leads from a diagnostic to the places of its notes", async () => {
    const { say, next, received, answer } = connected();
    say(open("int x;\nint x();\n"));
    await next();
    const line = (n: number) => ({
      start: { line: n, character: 4 },
      end: { line: n, character: 5 },
    });
    const note = (uri: string, n: number, message: string) => ({
      location: { uri, range: line(n) },
      message,
    });
    const found = (own: string, header: string) => ({
      ...{ range: line(1), message: "Redefinition of 'x'" },
      relatedInformation: [note(own, 0, "Previous definition"), note(header, 9, "Declared here")],
    });
    const header = "file:///sysroot/include/stdio.h";
    const diagnostics = [found(file, header)];
    // Of the library's own templates the reader hears nothing.
    diagnostics[0]?.relatedInformation.push(
      note(header, 5, "In instantiation of 'f' requested here"),
    );
    answer({ method: "textDocument/publishDiagnostics", params: { uri: file, diagnostics } });
    expect(received).toMatchObject([
      { params: { diagnostics: [found(uri, "playground://outside/")] } },
    ]);
  });

  it("puts the files beside the code into its directory, and tells an error in one by its name", async () => {
    const place = vi.fn(() => true);
    const { say, next, received, answer } = connected(place);
    const files = [{ name: "dir/a b.h", text: "int x" }];
    say({ method: "playground/documentContext", params: { textDocument: { uri }, files } });
    say(open('#include "dir/a b.h"\n'));
    await next();
    expect(place).toHaveBeenCalledWith("/a/main", files);
    await next();
    say(change(2, '#include "dir/a b.h"\n'));
    expect((await next()).params["forceRebuild"]).toBe(true);
    const at = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 1 } });
    const header = "file:///a/main/dir/a%20b.h";
    const related = { location: { uri: header, range: at(4) }, message: "Error occurred here" };
    const diagnostics = [
      { range: at(0), message: "In included file: expected ';'", relatedInformation: [related] },
    ];
    answer({ method: "textDocument/publishDiagnostics", params: { uri: file, diagnostics } });
    expect(received.at(-1)).toMatchObject({
      params: { diagnostics: [{ range: at(0), message: "dir/a b.h:5: expected ';'" }] },
    });
    answer({ id: 3, result: { uri: header } });
    expect(received.at(-1)).toMatchObject({
      result: { uri: "playground:///a/dir/a%20b.h" },
    });
  });

  it("opens a document with the files it came with, though others are told since", async () => {
    const place = vi.fn(() => false);
    const { say, next } = connected(place);
    const context = (text: string) => ({
      method: "playground/documentContext",
      params: { textDocument: { uri }, files: [{ name: "a.h", text }] },
    });
    say(context("one"));
    say(open("int x;"));
    say(context("two"));
    say(change(2, "int x;"));
    await next();
    expect(place).toHaveBeenLastCalledWith("/a/main", [{ name: "a.h", text: "one" }]);
    await next();
    expect((await next()).params["forceRebuild"]).toBe(true);
    expect(place).toHaveBeenLastCalledWith("/a/main", [{ name: "a.h", text: "two" }]);
  });

  it("gives a document that was closed no file until it is told of one, and never its own name", async () => {
    const place = vi.fn(() => false);
    const { say, next } = connected(place);
    const files = [{ name: "a.h", text: "" }];
    const all = [...files, { name: "main.cpp", text: "" }];
    say({ method: "playground/documentContext", params: { textDocument: { uri }, files: all } });
    say(open("int x;"));
    await next();
    expect(place).toHaveBeenLastCalledWith("/a/main", files);
    say({ method: "textDocument/didClose", params: { textDocument: { uri } } });
    say(open("int x;"));
    for (let n = 0; n < 4; n++) await next();
    expect(place).toHaveBeenCalledTimes(3);
    expect(place).toHaveBeenLastCalledWith("/a/main", []);
  });

  it("renames a name of a header there too, so that the host refuses it", async () => {
    const { say, next, received, answer } = connected();
    const files = [{ name: "a.h", text: "int twice(int);" }];
    say({ method: "playground/documentContext", params: { textDocument: { uri }, files } });
    say(open("int y = twice(1);"));
    await next();
    await next();
    const at = (line: number) => ({ start: { line, character: 4 }, end: { line, character: 9 } });
    const header = "file:///a/main/a.h";
    const rename = async (id: number, from: string) => {
      const params = { textDocument: { uri }, position: at(0).start, newName: "dbl" };
      say({ id, method: "textDocument/rename", params });
      for (const method of ["textDocument/definition", "textDocument/declaration"]) {
        const asked = await next();
        expect(asked.method).toBe(method);
        answer({ id: asked.id, result: [{ uri: from, range: at(0) }] });
      }
      await next();
      answer({ id, result: { changes: { [file]: [{ range: at(0), newText: "dbl" }] } } });
      const { result } = received.at(-1) as { result: { changes: object } };
      return Object.keys(result.changes);
    };
    expect(await rename(1, header)).toEqual([uri, "playground:///a/a.h"]);
    expect(await rename(2, file)).toEqual([uri]);
    expect(await rename(3, "file:///sysroot/include/stdio.h")).toEqual([uri]);
    expect(received).toHaveLength(3);
  });

  it("answers under the package's name, as the worker without clangd does", () => {
    const { received, answer } = connected();
    answer({ id: 1, result: { capabilities: {}, serverInfo: { name: "clangd", version: "23" } } });
    expect(received).toMatchObject([
      { result: { serverInfo: { name: "cpp", version: "23.1.8" } } },
    ]);
  });

  it("names the host's documents to the host, and no header", async () => {
    const { say, next, received, answer } = connected();
    say(open("int x;"));
    await next();
    await next();
    answer({ id: 1, result: [{ uri: file }, { uri: "file:///sysroot/include/stdio.h" }] });
    answer({ method: "textDocument/publishDiagnostics", params: { uri: "file:///b/main.cpp" } });
    expect(received).toEqual([{ id: 1, result: [{ uri }, { uri: "playground://outside/" }] }]);
  });

  it("goes on with a new clangd when one ends on a text, and leaves that text out", async () => {
    const { say, next, received, answer, restart } = connected();
    const other = "playground:///b/main.cpp";
    const about = (id: number, uri: string) => ({
      id,
      method: "textDocument/hover",
      params: { textDocument: { uri } },
    });
    const opened = async () => {
      expect(await next()).toMatchObject({ method: "workspace/didChangeConfiguration" });
      return next();
    };
    say({ id: 1, method: "initialize", params: { capabilities: {} } });
    await next();
    answer({ id: 1, result: { capabilities: {} } });
    say({
      method: "textDocument/didOpen",
      params: { textDocument: { uri: other, languageId: "cpp", version: 1, text: "int y;" } },
    });
    await opened();
    say(open("int x;\nint z;\n"));
    await opened();
    say(change(2, "int x;\ndeep\n"));
    say(about(2, uri));
    await next();
    await next();
    received.length = 0;

    expect(restart("too deep")).toBe(true);
    const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } };
    expect(received).toMatchObject([
      { id: 2, result: null },
      {
        method: "textDocument/publishDiagnostics",
        params: { uri, version: 2, diagnostics: [{ range, message: "too deep" }] },
      },
    ]);
    const first = await next();
    expect(first).toMatchObject({ method: "initialize", params: { rootUri: null } });
    received.length = 0;
    answer({ id: first.id as string, result: { capabilities: {} } });
    expect(received).toEqual([]);
    expect((await next()).method).toBe("initialized");

    // The text that ended it is asked nothing; the other one is there again when it is asked.
    say(about(3, uri));
    say(about(4, other));
    expect(await opened()).toMatchObject({ params: { textDocument: { text: "int y;" } } });
    expect((await next()).id).toBe(4);
    expect(received).toEqual([{ jsonrpc: "2.0", id: 3, result: null }]);

    say(change(3, "int x;\n"));
    expect(await opened()).toMatchObject({
      method: "textDocument/didOpen",
      params: { textDocument: { uri: file, languageId: "cpp", version: 3, text: "int x;\n" } },
    });
  });

  it("does not start another clangd if one ends on no text", async () => {
    const { say, next, restart } = connected();
    say({ id: 1, method: "initialize", params: { capabilities: {} } });
    await next();
    expect(restart("broken")).toBe(false);
  });

  it("closes the worker on exit", () => {
    const { say, close } = connected();
    say({ method: "exit" });
    expect(close).toHaveBeenCalledOnce();
  });
});
