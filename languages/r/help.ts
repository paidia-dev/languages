/** What R's help pages say, from the files that docs.R wrote when the package was built. */

interface Page {
  title: string;
  about: string;
  arguments?: Record<string, string>;
}

/** The help of one package. */
export interface PackageHelp {
  topics: Page[];
  /** A name's page and its usage. */
  names: Record<string, [page: number, usage: string]>;
}

const has = (of: object, key: string) => Object.hasOwn(of, key);

export class Help {
  readonly #packages = new Map<string, PackageHelp>();

  constructor(packages: Record<string, PackageHelp>) {
    for (const [name, help] of Object.entries(packages)) this.add(name, help);
  }

  add(name: string, help: PackageHelp): void {
    this.#packages.set(name, help);
  }

  /** The page of a name, `p::name` too; a package added later comes first, as one attached later does. */
  #find(name: string, from?: string) {
    const [, given, bare] = /^(?:(.*?):::?)?(.*)$/s.exec(name) as unknown as [
      string,
      string?,
      string?,
    ];
    const wanted = from ?? given;
    const own = bare as string;
    for (const [title, help] of [...this.#packages].reverse()) {
      if ((wanted !== undefined && wanted !== title) || !has(help.names, own)) continue;
      const [page, usage] = help.names[own] as [number, string];
      return { package: title, page: help.topics[page] as Page, usage };
    }
    return undefined;
  }

  usage(name: string): string | undefined {
    const usage = this.#find(name)?.usage.split("\n", 1)[0];
    return usage === "" ? undefined : usage;
  }

  /** What the page of a function says of one of its arguments. */
  argument(called: string, name: string): string | undefined {
    const described = this.#find(called)?.page.arguments;
    return described && has(described, name) ? described[name] : undefined;
  }

  /** A name's page in short, as Markdown. */
  describe(name: string, from?: string): string | undefined {
    const found = this.#find(name, from);
    if (found === undefined) return undefined;
    const { page, usage } = found;
    return [
      ...(usage === "" ? [] : [`\`\`\`r\n${usage}\n\`\`\``]),
      `**${page.title}** (\`${found.package}\`)`,
      page.about,
    ].join("\n\n");
  }
}
