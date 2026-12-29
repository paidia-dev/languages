export interface Guest {
  name: string;
  /** Someone whom the guest should not sit with. */
  not?: string;
}

/** Gives each guest the first table with a free chair and no trouble. */
export function seat(guests: readonly Guest[], chairs: number): Guest[][] {
  const tables: Guest[][] = [];
  for (const guest of guests) {
    const free = tables.find(
      (table) =>
        table.length < chairs &&
        table.every((other) => other.not !== guest.name && guest.not !== other.name),
    );
    if (free) free.push(guest);
    else tables.push([guest]);
  }
  return tables;
}
