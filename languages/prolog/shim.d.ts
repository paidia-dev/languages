/** Vite's `?raw` import: the file's text. */
declare module "*.pl?raw" {
  const text: string;
  export default text;
}
