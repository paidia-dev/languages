/**
 * What the package uses of the library `messageformat`. modules/languages/messageformat.nix fetches it, and
 * build.ts bundles it.
 */
declare module "messageformat/cst" {
  import type { Model } from "messageformat";
  /** On a node of the model, where it stands in the text. */
  export const cstKey: unique symbol;
  /** The message as it is written, also with mistakes. */
  export interface Tree {
    type: "simple" | "complex" | "select";
    errors: { type: string; message: string; start: number; end: number }[];
  }
  export function parseCST(text: string): Tree;
  /** Throws the first mistake. */
  export function messageFromCST(tree: Tree): Model.Message;
}

declare module "messageformat/functions" {
  import type { MessageFunctions } from "messageformat";
  export const DraftFunctions: MessageFunctions;
}

declare module "messageformat" {
  import type { cstKey } from "messageformat/cst";
  interface Placed {
    [cstKey]?: { start: number; end: number };
  }
  export namespace Model {
    interface VariableRef extends Placed {
      type: "variable";
      name: string;
    }
    interface Literal extends Placed {
      type: "literal";
      value: string;
    }
    interface CatchallKey extends Placed {
      type: "*";
    }
    interface FunctionRef extends Placed {
      type: "function";
      name: string;
    }
    interface Expression extends Placed {
      type: "expression";
      arg?: Literal | VariableRef;
      functionRef?: FunctionRef;
    }
    interface Markup extends Placed {
      type: "markup";
    }
    type Pattern = (string | Expression | Markup)[];
    interface Variant extends Placed {
      keys: (Literal | CatchallKey)[];
      value: Pattern;
    }
    interface Declaration extends Placed {
      type: "input" | "local";
      name: string;
      value: Expression;
    }
    interface PatternMessage extends Placed {
      type: "message";
      declarations: Declaration[];
      pattern: Pattern;
    }
    interface SelectMessage extends Placed {
      type: "select";
      declarations: Declaration[];
      selectors: VariableRef[];
      variants: Variant[];
    }
    type Message = PatternMessage | SelectMessage;
  }
  /** Functions such as `:date`, by their names. */
  export type MessageFunctions = Record<string, unknown>;
  /** A piece of a formatted message: what it is, and its text or its parts. */
  export interface MessagePart {
    type: string;
    value?: string;
    /** Of a part that could not be formatted. */
    source?: string;
    parts?: { value: string }[];
  }
  type OnError = (error: { type: string; message: string; source: string }) => void;
  export class MessageFormat {
    constructor(
      language: string,
      message: Model.Message,
      options: { functions: MessageFunctions; bidiIsolation: "none" },
    );
    format(values: Record<string, unknown>, onError: OnError): string;
    formatToParts(values: Record<string, unknown>, onError: OnError): MessagePart[];
  }
  /** Tells what is wrong with a message that can be read. */
  export function validate(
    message: Model.Message,
    onError: (type: string, node: Placed) => void,
  ): void;
  export function visit(
    message: Model.Message,
    visitors: {
      expression?: (expression: Model.Expression) => void;
      functionRef?: (ref: Model.FunctionRef) => void;
      value?: (value: Model.Literal | Model.VariableRef) => void;
    },
  ): void;
  export function parseMessage(text: string): Model.Message;
  export function stringifyMessage(message: Model.Message): string;
}
