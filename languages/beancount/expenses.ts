/**
 * What was spent, as bars: a picture for each currency, in it a bar for each account under Expenses, the largest
 * first, and below it the accounts that it is made of. A bar and the entries that it adds up mark each other.
 */
import type { Item, Range } from "@paidia/protocol";
import type { ParsedLedger } from "@rustledger/wasm";
import { areasOf } from "../areas.ts";
import { type Bar, bars, cut, rowBox } from "../chart.ts";
import { described } from "../described.ts";
import { note } from "../show.ts";
import { type Account, accounts, currenciesOf, lineOf, named } from "./ledger.ts";

/** How rustledger's `account_sortkey` begins for an account under Expenses, whatever the ledger calls that. */
const EXPENSES = "4-";
/** Bars of one picture. */
const MOST = 100;
const MAX_LABEL = 20;

const isWithin = (account: string, whole: string) =>
  account === whole || account.startsWith(`${whole}:`);

export function expenses(text: string, ledger: ParsedLedger): Item[] {
  const all = [...accounts(ledger)].flatMap(([key, one]) =>
    key.startsWith(EXPENSES) ? [one] : [],
  );
  const lines = text.split("\n");
  const postings = ledger
    .query("SELECT account, currency, lineno")
    .rows.map(([account, currency, line]) => ({
      account: String(account),
      currency,
      range: lineOf(lines, Number(line) - 1),
    }));
  const opened = named(text, ledger);
  const pictures = currenciesOf(ledger, all).map((currency) => {
    const placesOf = (whole: string) =>
      [
        opened.get(`open ${whole}`),
        ...postings
          .filter((one) => one.currency === currency && isWithin(one.account, whole))
          .map(({ range }) => range),
      ].filter((range) => range !== undefined);
    return picture(currency, all, placesOf);
  });
  return pictures.length > 0 ? pictures : [note("The ledger has no expenses.")];
}

function picture(
  currency: string,
  all: readonly Account[],
  placesOf: (account: string) => Range[],
): Item {
  // Where a refund makes up for what else was spent, an account holds nothing, though those below it do.
  const amountOf = ({ held }: Account) => held.get(currency) ?? "0";
  const used = all.filter(({ account }) =>
    all.some((one) => one.held.has(currency) && isWithin(one.account, account)),
  );
  /** The accounts right below one, each with its own after it. */
  const below = (whole: string): Account[] =>
    used
      .filter(({ account }) => account.slice(0, account.lastIndexOf(":")) === whole)
      .sort((a, b) => Number(amountOf(b)) - Number(amountOf(a)))
      .flatMap((one) => [one, ...below(one.account)]);
  const [whole] = used.filter(({ account }) => !account.includes(":"));
  const rows = whole ? below(whole.account) : [];
  const shown = rows.slice(0, MOST);
  const total = `${whole ? amountOf(whole) : "0"} ${currency} in all`;
  const title = `Expenses, ${total}`;
  const words = rows.map((one) => `${one.account}: ${amountOf(one)} ${currency}`);
  const chart = shown.map((one): Bar => {
    const parts = one.account.split(":");
    const amount = amountOf(one);
    return {
      label: cut(parts.at(-1) ?? "", MAX_LABEL),
      depth: parts.length - 2,
      value: Number(amount),
      words: [amount],
    };
  });
  const rest = rows.length - shown.length;
  if (rest > 0) chart.push({ label: `and ${rest} more` });
  return {
    kind: "image/svg+xml",
    data: bars(title, chart, { heading: total }),
    text: described(title, words),
    areas: areasOf(
      shown.map(({ account }, i) => ({
        // Below the heading.
        box: rowBox(i + 1),
        ranges: placesOf(account),
        label: words[i] ?? "",
      })),
    ),
  };
}
