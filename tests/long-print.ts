/**
 * One print longer than a message holds (the framework's `MAX_MESSAGE_LENGTH`, 16 Mi
 * characters), a step of each runner's spec: the worker library cuts the text into pieces, so
 * the host gets all of it, in several items (the framework's D163). The package is loaded.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixture.ts";

/** How many `x` the program prints, 17 Mi: more than one message holds. */
export const LONG = 17 * 1024 * 1024;

/** Runs `program`, which prints `LONG` times `x`, and expects that text whole, in several items. */
export function expectLongPrint(page: Page, id: string, uri: string, program: string) {
  return test.step("a print longer than one message arrives whole, in several items", async () => {
    const got = await page.evaluate(
      async ({ id, uri, program, run }) => {
        window.harness.open(id, uri, program);
        const { streamed, result } = await window.harness.run(id, uri);
        const texts = [...streamed, ...(result.items ?? [])].map(({ data }) =>
          typeof data === "string"
            ? data
            : typeof (data as { text?: unknown } | null)?.text === "string"
              ? (data as { text: string }).text
              : "",
        );
        // The longest run of `x` across the items, in their order.
        let longest = 0;
        let length = 0;
        for (const text of texts)
          for (let i = 0; i < text.length; i++) {
            length = text.charCodeAt(i) === 0x78 ? length + 1 : 0;
            if (length > longest) longest = length;
          }
        const got = {
          status: result.status,
          longest,
          several: texts.filter((t) => t.includes(run)).length > 1,
        };
        // What a failed run said, to read in the failure.
        if (result.status === "ok") return got;
        return {
          ...got,
          said: JSON.stringify([...streamed, ...(result.items ?? [])]).slice(0, 4000),
        };
      },
      { id, uri, program, run: "x".repeat(64) },
    );
    expect(got).toEqual({ status: "ok", longest: LONG, several: true });
  });
}
