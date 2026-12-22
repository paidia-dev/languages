import { afterEach, expect, test, vi } from "vitest";
import { loadOcaml } from "./ocaml-script.ts";

afterEach(() => vi.unstubAllGlobals());

test("the script's listener for errors is left out, others are kept", async () => {
  const added: string[] = [];
  const listen = (type: string) => void added.push(type);
  let loaded = "";
  vi.stubGlobal("addEventListener", listen);
  vi.stubGlobal("importScripts", (url: string) => {
    loaded = url;
    globalThis.addEventListener("error", () => {});
    globalThis.addEventListener("message", () => {});
  });
  await expect(loadOcaml("a.js", Promise.resolve(3))).resolves.toBe(3);
  expect(loaded).toBe("a.js");
  expect(added).toEqual(["message"]);
  expect(globalThis.addEventListener).toBe(listen);
});

test("the worker listens again after a script that does not load", async () => {
  const listen = () => {};
  vi.stubGlobal("addEventListener", listen);
  vi.stubGlobal("importScripts", () => {
    throw new Error("no such file");
  });
  await expect(loadOcaml("a.js", Promise.resolve())).rejects.toThrow("no such file");
  expect(globalThis.addEventListener).toBe(listen);
});
