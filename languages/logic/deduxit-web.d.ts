/**
 * The part of deduxit's WebAssembly bindings (`deduxit_web.js`, wasm-bindgen's
 * output for `--target web`) that the server calls. Every call takes and
 * returns JSON text; one that fails throws the error's JSON as a string. The
 * build maps this module name to the built file (`build.ts`).
 */
declare module "deduxit-web" {
  export default function init(options: {
    module_or_path: Promise<Response> | Response | BufferSource;
  }): Promise<unknown>;

  export function about(): string;
  export function workspace_statement(
    suite: string,
    text: string,
    parameter: string,
    settings: string,
  ): string;
  export function start(
    suite: string,
    statement: string,
    parameter: string,
    settings: string,
  ): string;
  export function candidates(
    suite: string,
    session: string,
    goal: number,
    place: string,
    settings: string,
  ): string;
  export function apply(
    suite: string,
    session: string,
    goal: number,
    step: string,
    settings: string,
  ): string;
  export function undo(suite: string, session: string, settings: string): string;
  export function close(suite: string, session: string, goal: number, settings: string): string;
  export function hint(suite: string, session: string, goal: number, settings: string): string;
  export function split_passes(
    session: string,
    goal: number,
    step: string,
    settings: string,
  ): boolean;
  export function draw(session: string, settings: string): string;
  export function draw_net(session: string, settings: string): string;
  export function export_as(session: string, format: string, settings: string): string;
  export function term(session: string, settings: string): string;

  export function ordinary_draw(session: string, settings: string): string;
  export function ordinary_export(session: string, format: string, settings: string): string;
  export function ordinary_read(input: string, logic: string, settings: string): string;
  export function ordinary_model_drawing(outcome: string, settings: string): string;
  export function ordinary_table(sequent: string, settings: string): string;
  export function ordinary_tableau(sequent: string, settings: string): string;
  export function ordinary_term(session: string, settings: string): string;

  export function modal_decide(statement: string, settings: string): string;
  export function modal_draw(outcome: string, settings: string): string;
  export function modal_export(outcome: string, format: string, settings: string): string;

  export function lambda_read(text: string, calculus: string, settings: string): string;
  export function lambda_read_type(text: string, settings: string): string;
  export function lambda_check(term: string, settings: string): string;
  export function lambda_reduce(term: string, options: string, settings: string): string;
  export function lambda_infer(term: string, settings: string): string;
  export function lambda_inhabit(type: string, settings: string): string;
  export function lambda_enumerate(type: string, options: string, settings: string): string;
  export function lambda_draw(typing: string, settings: string): string;
  export function lambda_export(typing: string, format: string, settings: string): string;

  export function rules_calculus(name: string): string;
  export function rules_assume(session: string, goal: number, settings: string): string;
  export function rules_draw(session: string, settings: string): string;
  export function rules_export(session: string, format: string, settings: string): string;
}
