/** Vite's `?raw` import: the file's text. */
declare module "*.lua?raw" {
  const text: string;
  export default text;
}
