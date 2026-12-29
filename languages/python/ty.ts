/** What ty's WebAssembly build offers (`ty_wasm`, modules/languages/_python/ty.nix), as far as the editor uses it. */

export interface TyRange {
  start: TyPosition;
  end: TyPosition;
}
export interface TyPosition {
  line: number;
  column: number;
}
export interface TyDiagnostic {
  message(): string;
  id(): string;
  severity(): number;
  toRange(workspace: Workspace): TyRange | undefined;
  free(): void;
}
export interface Handle {
  free(): void;
}
/** An edit that goes with a completion or an action, such as the import it needs. */
export interface TyEdit {
  range: TyRange;
  new_text: string;
}
export interface Completion {
  name: string;
  kind: number | undefined;
  detail: string | undefined;
  /** What goes in where it is not the name: `sep=`, or a name behind its module. */
  insert_text: string | undefined;
  additional_text_edits: TyEdit[] | undefined;
}
/** What mends a diagnostic. */
export interface CodeAction {
  title: string;
  edits: TyEdit[];
  /** Not so of the action that only hides the diagnostic, with `# ty: ignore`. */
  preferred: boolean;
}
export interface Workspace {
  openFile(path: string, contents: string): Handle;
  updateOptions(options: unknown): void;
  updateFile(handle: Handle, contents: string): void;
  closeFile(handle: Handle): void;
  checkFile(handle: Handle): TyDiagnostic[];
  hover(handle: Handle, position: TyPosition): { markdown: string } | undefined;
  completions(handle: Handle, position: TyPosition): Completion[];
  semanticTokens(handle: Handle): SemanticToken[];
  codeActions(handle: Handle, diagnostic: TyDiagnostic): CodeAction[] | undefined;
  gotoDefinition(handle: Handle, position: TyPosition): LocationLink[];
  gotoReferences(handle: Handle, position: TyPosition): LocationLink[];
  prepareRename(handle: Handle, position: TyPosition): TyRange | undefined;
  rename(handle: Handle, position: TyPosition, name: string): RenameEdit[];
  signatureHelp(handle: Handle, position: TyPosition): SignatureHelp | undefined;
  inlayHints(handle: Handle, range: TyRange): InlayHint[];
  /** By Ruff's formatter; nothing if the text has an error of syntax. */
  format(handle: Handle): string | undefined;
  /** A file of the standard library, by the path that a `LocationLink` names. */
  getVendoredFile(path: string): Handle;
  sourceText(handle: Handle): string;
}
export interface SemanticToken {
  readonly kind: number;
  readonly range: TyRange;
  free(): void;
}
/** A place: in full, and the name in it. */
export interface LocationLink {
  path: string;
  full_range: TyRange;
  selection_range: TyRange | undefined;
}
export interface RenameEdit {
  path: string;
  range: TyRange;
  new_text: string;
}
export interface SignatureHelp {
  active_signature: number | undefined;
  signatures: {
    label: string;
    documentation: string | undefined;
    active_parameter: number | undefined;
    parameters: { label: string; documentation: string | undefined }[];
  }[];
}
export interface InlayHint {
  /** 0: a type, 1: a parameter. */
  kind: number;
  label: { label: string }[];
  position: TyPosition;
}

export interface TyModule {
  (options: { module_or_path: Response }): Promise<unknown>;
  Workspace: new (root: string, encoding: number, options: unknown) => Workspace;
  Range: new (start: TyPosition, end: TyPosition) => TyRange;
  Position: new (line: number, column: number) => TyPosition;
  PositionEncoding: { Utf16: number };
  version(): string;
}
