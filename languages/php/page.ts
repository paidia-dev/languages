/**
 * The page a program printed: what it wrote to stdout, where that begins as a whole page does,
 * `<!doctype html>` or `<html`. A program that prints a few tags among its text is no page.
 */

/** The longest page that is drawn. A longer one is still shown as text. */
const MAX_LENGTH = 1024 * 1024;

const PAGE = /^\s*<(!doctype\s+html|html)\b/i;
/** Text that has told whether it is a page: its first tag is whole, or it begins with none. */
const TOLD = /^\s*([^\s<]|<[^>]*>|<[^>]{64})/;

export class PrintedPage {
  #text = "";
  #page: boolean | undefined;

  /** What the program wrote next. */
  add(text: string): void {
    if (this.#page === false) return;
    this.#text += text;
    if (this.#page === undefined && TOLD.test(this.#text)) this.#page = PAGE.test(this.#text);
    if (this.#page === false || this.#text.length > MAX_LENGTH) {
      this.#page = false;
      this.#text = "";
    }
  }

  /** The page, once the program has ended. */
  get text(): string | undefined {
    return this.#page ? this.#text : undefined;
  }
}
