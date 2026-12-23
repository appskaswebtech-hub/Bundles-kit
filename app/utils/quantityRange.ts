type Break = { type: string; quantity: number; maxQuantity?: number | null };

/** Why a "Quantity range" break can't work as entered, or undefined if it's fine. */
export function quantityRangeError(qb: Break): string | undefined {
  if (qb.type !== "QUANTITY_RANGE") return undefined;
  if (!qb.maxQuantity) return "Enter the highest quantity for this range.";
  if (qb.maxQuantity < qb.quantity) {
    return `Max quantity must be ${qb.quantity} or more.`;
  }
  return undefined;
}

/** First range error of a bundle's breaks, naming the break, or null. */
export function firstQuantityRangeError(breaks: Break[] | undefined): string | null {
  for (const [idx, qb] of (breaks ?? []).entries()) {
    const error = quantityRangeError(qb);
    if (error) return `Quantity break #${idx + 1}: ${error}`;
  }
  return null;
}

/** Highest quantity a break covers: the max for a range, else its own quantity. */
export function lastQuantity(qb: Break): number {
  return qb.type === "QUANTITY_RANGE" ? Math.max(qb.quantity, qb.maxQuantity ?? 0) : qb.quantity;
}
