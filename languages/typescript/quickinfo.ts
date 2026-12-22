/**
 * Hover of the TypeScript package without JSPI (./lsp.ts): what TypeScript's quick info says of
 * the name at a place, built from TypeScript 7's checker (`typescript/sync`), whose API has no
 * quick info of its own. The first line is the declaration as TypeScript shows it (`const greeting: "hi"`,
 * `function add(a: number, b: number): number`, `(method) Console.log(...data: any[]): void`,
 * `(property) Point.x: number`, `interface Console`), then the symbol's documentation and
 * its JSDoc tags.
 */
import {
  getTouchingPropertyName,
  isCallOrNewExpression,
  isIdentifier,
  isParameterDeclaration,
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isVariableDeclaration,
  isVariableDeclarationList,
  type Node,
  NodeFlags,
  type SourceFile,
} from "typescript-7/ast";
import {
  type Checker,
  type Signature,
  SignatureKind,
  SymbolFlags,
  type Symbol as TsSymbol,
  TypeFormatFlags,
} from "typescript-7/sync";

/** `const`, `let`, `using` or `var`: how a variable is declared. */
function variableKeyword(declaration: Node | undefined): string {
  if (declaration === undefined || !isVariableDeclaration(declaration)) return "var";
  const list = declaration.parent;
  if (!isVariableDeclarationList(list)) return "var";
  if (list.flags & NodeFlags.Using) return list.flags & NodeFlags.Const ? "await using" : "using";
  if (list.flags & NodeFlags.Const) return "const";
  if (list.flags & NodeFlags.Let) return "let";
  return "var";
}

/** The signature a call at `node` resolves to, when `node` names what is called. */
function calledSignature(checker: Checker, node: Node): Signature | undefined {
  const callee =
    isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
  const call = callee.parent;
  if (!isCallOrNewExpression(call) || call.expression !== callee) return undefined;
  const signature = checker.getResolvedSignature(call);
  return checker.isUnknownSignature(signature) ? undefined : signature;
}

/** The first line of a symbol's quick info, as TypeScript writes it. */
export function declarationLine(checker: Checker, symbol: TsSymbol, node: Node): string {
  const { flags, name } = symbol;
  const declaration = symbol.valueDeclaration?.resolve() ?? symbol.declarations[0]?.resolve();
  const parent = symbol.getParent();
  const owner = parent === undefined ? "" : `${checker.symbolToString(parent)}.`;
  const typeAt = () => checker.typeToString(checker.getTypeOfSymbolAtLocation(symbol, node), node);
  const signatures = (prefix: string) => {
    const type = checker.getTypeOfSymbolAtLocation(symbol, node);
    const all = checker.getSignaturesOfType(type, SignatureKind.Call);
    const shown = calledSignature(checker, node) ?? all[0];
    if (shown === undefined) return `${prefix}: ${checker.typeToString(type, node)}`;
    const more = all.length > 1 ? ` (+${all.length - 1} overload${all.length > 2 ? "s" : ""})` : "";
    return `${prefix}${checker.signatureToString(shown, node)}${more}`;
  };
  if (flags & SymbolFlags.Class)
    return `class ${checker.typeToString(checker.getDeclaredTypeOfSymbol(symbol), node)}`;
  if (flags & SymbolFlags.Interface)
    return `interface ${checker.typeToString(checker.getDeclaredTypeOfSymbol(symbol), node)}`;
  if (flags & SymbolFlags.TypeAlias)
    return `type ${name} = ${checker.typeToString(checker.getDeclaredTypeOfSymbol(symbol), node, TypeFormatFlags.InTypeAlias)}`;
  if (flags & SymbolFlags.Enum)
    return `${flags & SymbolFlags.ConstEnum ? "const enum" : "enum"} ${name}`;
  if (flags & SymbolFlags.EnumMember) {
    const value = declaration === undefined ? undefined : checker.getConstantValue(declaration);
    const shown = typeof value === "string" ? JSON.stringify(value) : value;
    return `(enum member) ${owner}${name}${shown === undefined ? "" : ` = ${shown}`}`;
  }
  if (flags & SymbolFlags.TypeParameter) return `(type parameter) ${name}`;
  if (flags & SymbolFlags.Module) return `namespace ${checker.symbolToString(symbol)}`;
  if (flags & SymbolFlags.Function) return signatures(`function ${name}`);
  if (flags & SymbolFlags.Method) return signatures(`(method) ${owner}${name}`);
  if (flags & (SymbolFlags.Property | SymbolFlags.GetAccessor | SymbolFlags.SetAccessor))
    return `(property) ${owner}${name}: ${typeAt()}`;
  if (declaration !== undefined && isParameterDeclaration(declaration))
    return `(parameter) ${name}: ${typeAt()}`;
  if (flags & SymbolFlags.Alias) return `(alias) ${name}`;
  if (flags & SymbolFlags.Variable) return `${variableKeyword(declaration)} ${name}: ${typeAt()}`;
  return `${name}: ${typeAt()}`;
}

/** The hover of the name at `offset` in Markdown, or null if there is none. */
export function quickInfo(checker: Checker, file: SourceFile, offset: number): string | null {
  const node = getTouchingPropertyName(file, offset);
  if (!isIdentifier(node) && !isPrivateIdentifier(node)) return null;
  const named = checker.getSymbolAtLocation(node);
  if (named === undefined) return null;
  // An imported name says what it is where it comes from.
  const target = named.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(named) : named;
  const symbol = checker.isUnknownSymbol(target) ? named : target;
  const line = `${symbol === named ? "" : "(alias) "}${declarationLine(checker, symbol, node)}`;
  const docs = checker.getDocumentationCommentOfSymbol(symbol);
  const tags = checker
    .getJsDocTagsOfSymbol(symbol)
    .map((t) => `*@${t.name}* ${t.text ?? ""}`.trim())
    .join("\n\n");
  return [`\`\`\`typescript\n${line}\n\`\`\``, docs, tags]
    .filter((part) => part !== "")
    .join("\n\n");
}
