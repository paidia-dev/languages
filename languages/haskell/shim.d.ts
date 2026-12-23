/** Vite's `?raw` import: the file's text. */
declare module "*.hs?raw" {
  const text: string;
  export default text;
}
