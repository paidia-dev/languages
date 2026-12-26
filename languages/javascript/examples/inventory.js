export const worth = (items) => items.reduce((sum, { count, price }) => sum + count * price, 0);
