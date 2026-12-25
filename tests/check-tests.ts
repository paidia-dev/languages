/**
 * A page's tests (`check`, docs/plan.md L67), a step of the spec of each language that has them: the
 * package's worker judges a program in a browser as `checks.<id>-tests` has it do under Node.js, which
 * proves the rest. In Chromium alone, unless the language's runtime is another one elsewhere. The
 * package is loaded.
 */
import { itemsToText } from "@paidia/core/conformance";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixture.ts";

interface Checked {
  code: string;
  tests: string;
  /** What `check` says: `ok name`, or `FAIL name: message: expected 6, got 5`. */
  verdicts: string[];
  /**
   * The lines it marks in the code, if they are of interest: `line message`, from 1. The column of an
   * error is the browser's to choose.
   */
  places?: string[];
  browsers?: string[];
}

/** Checks `code` with `tests`, and expects these verdicts of a check that ran to its end. */
export async function expectVerdicts(
  page: Page,
  id: string,
  uri: string,
  { code, tests, verdicts, places, browsers = ["chromium"] }: Checked,
) {
  if (!browsers.includes(test.info().project.name)) return;
  await test.step("the page's tests give a verdict each", async () => {
    const { verdicts: said, ...rest } = await page.evaluate(
      async ({ id, uri, code, tests }) => {
        window.harness.open(id, uri, code);
        const { streamed, result } = await window.harness.run(id, uri, "check", undefined, {
          tests,
        });
        const last = (kind: string) =>
          [...streamed, ...(result.items ?? [])].findLast((i) => i.kind.includes(kind))?.data ?? [];
        const marks = last("diagnostics") as {
          range: { start: { line: number } };
          message: string;
        }[];
        return {
          status: result.status,
          verdicts: last("verdicts") as unknown[],
          places: marks.map(({ range, message }) => `${range.start.line + 1} ${message}`),
        };
      },
      { id, uri, code, tests },
    );
    const kind = "application/vnd.playground.verdicts+json";
    const got = {
      ...rest,
      verdicts: said.map((v) => itemsToText([{ kind, data: [v] }]).trimEnd()),
    };
    expect(got).toEqual({ status: "ok", verdicts, places: places ?? got.places });
  });
}
