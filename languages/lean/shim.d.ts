/** Vite's `?raw` import: the file's text. */
declare module "*.lean?raw" {
  const text: string;
  export default text;
}
