/** Vite's `?raw` import: the file's text. */
declare module "*.rb?raw" {
  const text: string;
  export default text;
}
