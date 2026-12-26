export interface Item {
  name: string;
  count: number;
  price: number;
}

export const worth = (items: Item[]): number =>
  items.reduce((sum, { count, price }) => sum + count * price, 0);
