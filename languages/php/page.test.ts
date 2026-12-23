import { expect, test } from "vitest";
import { PrintedPage } from "./page.ts";

const printed = (...texts: string[]) => {
  const page = new PrintedPage();
  for (const text of texts) page.add(text);
  return page.text;
};

test("what begins as a page does is one, however it is written", () => {
  expect(printed("<!doctype html>\n<p>One")).toBe("<!doctype html>\n<p>One");
  expect(printed("\n", "<!DOC", "TYPE html>", "<p>One")).toBe("\n<!DOCTYPE html><p>One");
  expect(printed('<html lang="en">', "</html>")).toBe('<html lang="en"></html>');
});

test("other output is none", () => {
  for (const text of ["", " \n", "One", "<p>One</p>", "<!-- <html> -->", "<htmlx>", "1 < 2 <html>"])
    expect(printed(text), text).toBeUndefined();
  expect(printed("One\n", "<!doctype html>")).toBeUndefined();
});

test("a page past the limit is not drawn", () => {
  expect(printed("<html>", "x".repeat(1024 * 1024))).toBeUndefined();
  expect(printed("<html>", "x".repeat(1024 * 1024), "more")).toBeUndefined();
});
