/**
 * What the bundle has in place of `@octokit/rest` and `@octokit/request-error`, the client of GitHub's API: the
 * language server makes one only when it is given a token (lsp.ts), and a playground has no network.
 */
export class Octokit {
  constructor() {
    throw new Error("A playground does not ask GitHub.");
  }
}
export class RequestError extends Error {}
