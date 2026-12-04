/** Vite's `?raw` import: the file's text. */
declare module "*.scm?raw" {
  const text: string;
  export default text;
}
