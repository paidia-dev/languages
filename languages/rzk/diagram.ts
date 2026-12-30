/**
 * Rzk's diagrams as images. The library writes each as an `<svg>` for a page that has the style and
 * the arrowhead (its docs/docs/en/reference/render.rzk.md). An image stands alone, so they are added
 * here, and the colours become the page's.
 */

/** Rzk's colours: terms, types, the names of the context, topes, what a larger shape leaves out. */
const COLOURS: Record<string, string> = {
  red: "var(--pg-ansi-1, #c62828)",
  blue: "var(--pg-ansi-4, #1565c0)",
  purple: "var(--pg-ansi-5, #7b1fa2)",
  orange: "var(--pg-ansi-3, #b26a00)",
  gray: "var(--pg-muted, #757575)",
  white: "var(--pg-surface, #fff)",
};

const colour = (name: string) => COLOURS[name] ?? name;

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * What the image of the definition `name` shows, for a reader who does not see it: the labels of its
 * points and its edges. Rzk outlines those of edges, which lie on them; a point without a name is a dot.
 */
function title(name: string, drawn: string): string {
  const labels = [...drawn.matchAll(/<text([^>]*)>([^<]*)</g)].map(([, tag = "", label = ""]) => ({
    of: tag.includes(" stroke=") ? "edges" : "points",
    label,
  }));
  const said = ["points", "edges"].flatMap((of) => {
    const own = labels.filter((l) => l.of === of && l.label !== "•").map((l) => l.label);
    return own.length > 0 ? [`${of} ${own.join(", ")}`] : [];
  });
  return escaped(name) + (said.length > 0 ? `: ${said.join("; ")}` : "");
}

/** Where an image begins and how high it is, in Rzk's units: a cube takes 375, an arrow is a line at its foot. */
function rows(drawn: string): { top: number; height: number } {
  const at = [...drawn.matchAll(/<text[^>]* y="(-?[\d.]+)"/g)].map(([, y]) => Number(y));
  if (at.length === 0) return { top: -200, height: 375 };
  const top = Math.max(-200, Math.floor(Math.min(...at)) - 30);
  return { top, height: Math.min(175, Math.ceil(Math.max(...at)) + 30) - top };
}

/** The image of a diagram that Rzk wrote for the definition `name`. */
export function image(name: string, written: string): string {
  const drawn = written
    // Nothing shows the titles within an image. Rzk writes labels as they are, also one with a `<` in it.
    .replace(/<title>.*?<\/title>(?=<\/(?:path|polyline)>)/gs, "")
    .replace(/(<text[^>]*>)(.*?)<\/text>/gs, (_, tag: string, label: string) =>
      label === "" ? "" : `${tag}${escaped(label)}</text>`,
    )
    .replace(
      /stroke="(\w+)" stroke-width="3" marker-end="url\(#arrow\)"/g,
      'stroke="$1" stroke-width="3" marker-end="url(#$1)"',
    )
    .replace(/style="fill: (\w+); opacity: ([\d.]+)"/g, 'fill="$1" opacity="$2"')
    .replace(
      /(fill|stroke)="(\w+)"/g,
      (_, name: string, value: string) => `${name}="${colour(value)}"`,
    );
  const heads = Object.keys(COLOURS)
    .filter((name) => drawn.includes(`url(#${name})`))
    .map(
      (name) =>
        `<marker id="${name}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 1 9 5 0 9z" fill="${colour(name)}"/></marker>`,
    );
  const { top, height } = rows(drawn);
  return drawn
    .replace(
      /^<svg [^>]*>/,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-175 ${top} 350 ${height}" width="224" height="${Math.round(height * 0.64)}" font-family="serif" font-size="28" text-anchor="middle" dominant-baseline="middle"><title>${title(name, drawn)}</title><defs>${heads.join("")}</defs>`,
    )
    .trim();
}

/**
 * Finds the diagrams among the lines Rzk writes: each comes after the step of its definition,
 * `[ 2 out of 5 ] Checking #define f`, from a line `<svg …>` to a line `</svg>`. The first `hidden`
 * commands are not the reader's, and their diagrams are left out.
 */
export function drawings(
  on: { step(name: string): void; draw(name: string, svg: string): void },
  hidden = 0,
) {
  let name = "";
  let command = 0;
  let open: string[] | undefined;
  return (line: string) => {
    if (open === undefined && line.startsWith('<svg class="rzk-render"')) open = [];
    if (open !== undefined) {
      open.push(line);
      if (line !== "</svg>") return;
      if (command > hidden) on.draw(name, image(name, open.join("\n")));
      open = undefined;
      return;
    }
    const [, number, said] = /^\[ (\d+) out of \d+ \] (.*)$/.exec(line) ?? [];
    if (said === undefined) return;
    command = Number(number);
    on.step(said);
    name = /^Checking #\S+ (.*)$/.exec(said)?.[1] ?? "";
  };
}
