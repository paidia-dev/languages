/**
 * Inlay hints of the TypeScript package without JSPI (./lsp.ts), built from TypeScript 7's
 * checker (`typescript/sync`), whose API has no inlay hints of its own. They follow TypeScript's
 * own language service with the preferences the editor shows by default (as TypeScript 6's
 * `provideInlayHints` did here, and as ./adapter.ts sets them for the server):
 *
 * - the names of parameters at literal arguments (`add(a: 1, b: 2)`), never where the argument
 *   is the parameter's name or where a comment already names it;
 * - the types a declaration leaves inferred: variables and properties (a `const` initialised
 *   with a literal, `new`, an object literal or an assertion shows none), parameters of a
 *   function with an unannotated one (a callback), and return types;
 * - enum members' values.
 *
 * A hint that only repeats what is written beside it stays out: a variable named as its type.
 */
import {
  type Expression,
  forEachLeadingCommentRange,
  isArrowFunction,
  isBindingPattern,
  isCallOrNewExpression,
  isEnumMember,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isLiteralExpression,
  isMethodDeclaration,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isVariableDeclaration,
  isVariableDeclarationList,
  type Node,
  NodeFlags,
  type SourceFile,
  SyntaxKind,
} from "typescript-7/ast";
import {
  type Checker,
  SymbolFlags,
  type Symbol as TsSymbol,
  type Type,
  TypeFlags,
  TypeFormatFlags,
} from "typescript-7/sync";

export interface Hint {
  /** An offset in the file. */
  offset: number;
  label: string;
  kind: "type" | "parameter" | "value";
}

const TYPE_FLAGS =
  TypeFormatFlags.AllowUniqueESSymbolType | TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

type Declared = Node & {
  type?: Node;
  initializer?: Expression;
  name?: Node;
};
type FunctionLike = Node & {
  parameters: readonly (Node & Declared & { questionToken?: Node })[];
  typeParameters?: readonly Node[];
  type?: Node;
  body?: Node;
};

const skipParentheses = (node: Node): Node =>
  isParenthesizedExpression(node) ? skipParentheses(node.expression) : node;

function isHintableLiteral(node: Node): boolean {
  if (isPrefixUnaryExpression(node))
    return (
      isLiteralExpression(node.operand) ||
      (isIdentifier(node.operand) && /^(Infinity|NaN)$/.test(node.operand.text))
    );
  switch (node.kind) {
    case SyntaxKind.TrueKeyword:
    case SyntaxKind.FalseKeyword:
    case SyntaxKind.NullKeyword:
    case SyntaxKind.NoSubstitutionTemplateLiteral:
    case SyntaxKind.TemplateExpression:
      return true;
  }
  if (isIdentifier(node)) return /^(undefined|Infinity|NaN)$/.test(node.text);
  return isLiteralExpression(node);
}

/** Whether a `const` or a parameter with a default gets a type hint: not when its initializer shows the type. */
function isHintableDeclaration(node: Declared): boolean {
  const isConst =
    isVariableDeclaration(node) &&
    isVariableDeclarationList(node.parent) &&
    (node.parent.flags & NodeFlags.Const) !== 0;
  if ((isParameterDeclaration(node) || isConst) && node.initializer !== undefined) {
    const value = skipParentheses(node.initializer);
    return !(
      isHintableLiteral(value) ||
      value.kind === SyntaxKind.NewExpression ||
      value.kind === SyntaxKind.ObjectLiteralExpression ||
      value.kind === SyntaxKind.AsExpression ||
      value.kind === SyntaxKind.TypeAssertionExpression
    );
  }
  return true;
}

const isModuleType = (type: Type): boolean =>
  ((type.getSymbol()?.flags ?? 0) & SymbolFlags.Module) !== 0;

const isFunctionLikeWithParameters = (node: Node): node is FunctionLike =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isFunctionDeclaration(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node) ||
  node.kind === SyntaxKind.SetAccessor ||
  node.kind === SyntaxKind.Constructor;

const supportsReturnType = (node: Node): node is FunctionLike =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isFunctionDeclaration(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node);

/** The name an argument already says: `x` and `a.x` both say `x`. */
function argumentName(node: Node): string | undefined {
  if (isIdentifier(node)) return node.text;
  if (isPropertyAccessExpression(node) && isIdentifier(node.name)) return node.name.text;
  return undefined;
}

/** The hints of the part of `file` from `from` to `to`, in the order of the text. */
export function inlayHints(checker: Checker, file: SourceFile, from: number, to: number): Hint[] {
  const text = file.text;
  const hints: Hint[] = [];
  const typeText = (type: Type, at: Node) => checker.typeToString(type, at, TYPE_FLAGS);
  const typeHint = (type: Type, at: Node, offset: number) => {
    if (isModuleType(type)) return;
    hints.push({ offset, label: `: ${typeText(type, at)}`, kind: "type" });
  };

  const variableLike = (node: Declared) => {
    if (node.name === undefined || isBindingPattern(node.name) || node.type !== undefined) return;
    const type = checker.getTypeAtLocation(node);
    if (
      node.initializer === undefined &&
      !(isPropertyDeclaration(node) && !(type.flags & TypeFlags.Any))
    )
      return;
    if (isVariableDeclaration(node) && !isHintableDeclaration(node)) return;
    if (isModuleType(type)) return;
    const shown = typeText(type, node);
    if (shown.toLowerCase() === node.name.getText(file).toLowerCase()) return;
    hints.push({ offset: node.name.end, label: `: ${shown}`, kind: "type" });
  };

  const callOrNew = (node: Node & { arguments?: readonly Expression[] }) => {
    const args = node.arguments ?? [];
    if (args.length === 0) return;
    const signature = checker.getResolvedSignature(node);
    if (checker.isUnknownSignature(signature)) return;
    const parameters = signature.getParameters();
    const rest = signature.hasRestParameter;
    args.forEach((original, i) => {
      const arg = skipParentheses(original);
      if (!isHintableLiteral(arg)) return;
      const last = parameters.length - 1;
      const parameter: TsSymbol | undefined = rest && i >= last ? parameters[last] : parameters[i];
      if (parameter === undefined) return;
      const variadic = rest && i === last;
      if (rest && i > last) return;
      if (!variadic && argumentName(arg) === parameter.name) return;
      let named = false;
      forEachLeadingCommentRange(text, original.pos, (pos, end) => {
        const comment = text.slice(pos, end);
        const said = comment.startsWith("/*") ? comment.slice(2, -2) : comment.slice(2);
        if (said.trim().replace(/\s*=$/, "") === parameter.name) named = true;
      });
      if (named) return;
      hints.push({
        offset: original.getStart(file),
        label: `${variadic ? "..." : ""}${parameter.name}:`,
        kind: "parameter",
      });
    });
  };

  const parameterTypes = (node: FunctionLike) => {
    const unannotated = node.parameters.some((p) => p.type === undefined);
    if (node.typeParameters !== undefined || !unannotated) return;
    for (const parameter of node.parameters) {
      if (parameter.type !== undefined || !isHintableDeclaration(parameter)) continue;
      if (parameter.name === undefined || isBindingPattern(parameter.name)) continue;
      const symbol = checker.getSymbolAtLocation(parameter.name);
      if (symbol === undefined) continue;
      typeHint(
        checker.getTypeOfSymbolAtLocation(symbol, parameter),
        parameter,
        (parameter.questionToken ?? parameter.name).end,
      );
    }
  };

  const returnType = (node: FunctionLike) => {
    if (node.type !== undefined || node.body === undefined) return;
    const children = node.getChildren(file);
    if (isArrowFunction(node) && !children.some((c) => c.kind === SyntaxKind.OpenParenToken))
      return;
    const signature = checker.getSignatureFromDeclaration(node);
    if (checker.isUnknownSignature(signature)) return;
    const close = children.find((c) => c.kind === SyntaxKind.CloseParenToken);
    typeHint(checker.getReturnTypeOfSignature(signature), node, close?.end ?? node.pos);
  };

  const visit = (node: Node): void => {
    if (node.end < from || node.pos > to || node.getFullWidth() === 0) return;
    if (node.kind >= SyntaxKind.FirstTypeNode && node.kind <= SyntaxKind.LastTypeNode) return;
    if (isVariableDeclaration(node) || isPropertyDeclaration(node)) variableLike(node);
    else if (isEnumMember(node)) {
      if (node.initializer === undefined) {
        const value = checker.getConstantValue(node);
        if (value !== undefined)
          hints.push({
            offset: node.end,
            label: `= ${typeof value === "string" ? JSON.stringify(value) : value}`,
            kind: "value",
          });
      }
    } else if (isCallOrNewExpression(node)) callOrNew(node);
    else if (isFunctionLikeWithParameters(node)) {
      parameterTypes(node);
      if (supportsReturnType(node)) returnType(node);
    }
    node.forEachChild(visit);
  };
  file.forEachChild(visit);
  return hints.sort((a, b) => a.offset - b.offset);
}
