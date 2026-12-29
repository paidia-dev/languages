/**
 * Cedar in WebAssembly (engine/): what the worker uses of the npm package `@cedar-policy/cedar-wasm`, and
 * the three answers of Cedar's language server. The worker file starts with wasm-bindgen's glue as a
 * function, `makeGlue` (build.ts), so that the worker can start a new instance: a text that is nested too
 * deeply for the stack leaves the old one in an unknown state.
 */
/** An error or a warning. Its places are bytes of UTF-8. */
export interface Fault {
  message: string;
  help: string | null;
  severity: string | null;
  sourceLocations: { label: string | null; start: number; end: number }[];
  related: Fault[];
}
type Answer<T = unknown> = { type: "failure"; errors: Fault[] } | ({ type: "success" } & T);

export interface Uid {
  type: string;
  id: string;
}
export interface Entity {
  uid: Uid;
  attrs: Record<string, unknown>;
  parents: Uid[];
}
export interface Request {
  principal: Uid;
  action: Uid;
  resource: Uid;
  context: Record<string, unknown>;
}
interface Policies {
  staticPolicies: string;
}

export interface Cedar {
  getCedarVersion(): string;
  checkParsePolicySet(policies: Policies): Answer;
  checkParseSchema(schema: string): Answer;
  checkParseEntities(call: { entities: unknown; schema?: string | undefined }): Answer;
  /** The text of each policy, in order: Cedar names them `policy0`, `policy1` and so on. */
  policySetTextToParts(text: string): Answer<{ policies: string[] }>;
  policyToJson(
    policy: string,
  ): Answer<{ json: { effect: string; annotations?: Record<string, string | null> } }>;
  getValidRequestEnvsPolicy(
    policy: string,
    schema: string,
  ): Answer<Record<"principals" | "actions" | "resources", string[]>>;
  validate(call: {
    schema: string;
    policies: Policies;
    validationSettings: { mode: "strict" };
  }): Answer<
    Record<"validationErrors" | "validationWarnings", { policyId: string; error: Fault }[]>
  >;
  isAuthorized(
    call: Request & {
      schema?: string | undefined;
      validateRequest: boolean;
      policies: Policies;
      entities: Entity[];
    },
  ): Answer<{
    response: {
      decision: "allow" | "deny";
      diagnostics: { reason: string[]; errors: { policyId: string; error: Fault }[] };
    };
  }>;
  formatPolicies(call: {
    policyText: string;
    lineWidth: number;
    indentWidth: number;
  }): Answer<{ formatted_policy: string }>;
  /** JSON of LSP's `Hover`, `CompletionItem[]` and `CodeAction[]`. A column counts characters. */
  hover(text: string, line: number, column: number, schema?: string): string | undefined;
  completions(text: string, line: number, column: number, schema?: string): string | undefined;
  fixes(uri: string, text: string, schema?: string): string | undefined;
}

declare const makeGlue: () => Cedar & {
  initSync(init: { module: WebAssembly.Module }): unknown;
};

export async function loadCedar(): Promise<Cedar> {
  const module = await WebAssembly.compileStreaming(fetch("cedar_playground_bg.wasm"));
  const start = () => {
    const glue = makeGlue();
    glue.initSync({ module });
    return glue;
  };
  let cedar = start();
  return new Proxy({} as Cedar, {
    get: (_, name) => {
      if (!(name in cedar)) return undefined;
      return (...given: unknown[]) => {
        try {
          return (cedar[name as keyof Cedar] as (...given: unknown[]) => unknown)(...given);
        } catch (error) {
          cedar = start();
          // Cedar's own stack is full, or the browser's: for that each browser has other words.
          throw error instanceof WebAssembly.RuntimeError || /stack|recursion/.test(String(error))
            ? new Error("The policies are nested too deeply for Cedar here.")
            : error;
        }
      };
    },
  });
}
