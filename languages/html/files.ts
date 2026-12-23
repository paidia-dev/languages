/** The files beside the code: which one an address of the page names, and which is the page of a stylesheet. */
import { DEFAULT_PAGE } from "./default-page.ts";

/** A file beside the code. */
export interface File {
  name: string;
  text: string;
}

/** The file that an address of the page names, if it is beside the code. */
export function fileAt(address: string, files: readonly File[]): File | undefined {
  const path = address
    .trim()
    .replace(/[?#].*$/s, "")
    .replace(/^(\.?\/)+/, "");
  return files.find(({ name }) => name === path);
}

/** Whether an address leads out of the page: to the web, or to a file that would have to be beside the code. */
export const leavesPage = (address: string): boolean => !/^\s*(data:|#|about:|$)/i.test(address);

/** Whether an address says which server or scheme it means, and so never a file beside the code. */
export const isAbsolute = (address: string): boolean =>
  /^\s*([a-z][a-z\d+.-]*:|\/\/)/i.test(address);

/** The markup that a stylesheet is for: the HTML file beside it, `index.html` before others. */
export function markupFor(files: readonly File[]): string {
  const pages = files.filter(({ name }) => /\.html?$/i.test(name));
  return (pages.find(({ name }) => name === "index.html") ?? pages[0])?.text ?? DEFAULT_PAGE;
}
