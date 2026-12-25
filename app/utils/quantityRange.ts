import { discountError } from "./numberField";

type Break = { type: string; quantity: number; maxQuantity?: number | null };
type DiscountBreak = Break & { discountType: string; discountValue: number };

/** Why a "Quantity range" break can't work as entered, or undefined if it's fine. */
export function quantityRangeError(qb: Break): string | undefined {
  if (qb.type !== "QUANTITY_RANGE") return undefined;
  if (!qb.maxQuantity) return "Enter the highest quantity for this range.";
  if (qb.maxQuantity < qb.quantity) {
    return `Max quantity must be ${qb.quantity} or more.`;
  }
  return undefined;
}

/** Why a break can't be saved as entered, or undefined if it's fine. */
export function quantityBreakError(qb: DiscountBreak): string | undefined {
  if (!(qb.quantity >= 1)) return "Quantity must be 1 or more.";
  return quantityRangeError(qb) ?? discountError(qb.discountType, qb.discountValue);
}

/** Set when an earlier line already uses this line's quantity. */
export function repeatedQuantityError(breaks: Break[], index: number): string | undefined {
  const { quantity } = breaks[index];
  return breaks.slice(0, index).some((qb) => Number(qb.quantity) === Number(quantity))
    ? `You already have a line for ${quantity}. Choose a different quantity.`
    : undefined;
}

/** First error of a bundle's breaks, naming the line, or null. */
export function firstQuantityBreakError(breaks: DiscountBreak[] | undefined): string | null {
  for (const [idx, qb] of (breaks ?? []).entries()) {
    const error = quantityBreakError(qb) ?? repeatedQuantityError(breaks!, idx);
    if (error) return `Line ${idx + 1}: ${error}`;
  }
  return null;
}

/**
 * Why the lines as a whole can't be saved, or null if at least one gives a
 * discount. `line` is what the page calls them, e.g. "offer".
 */
export function offersError(breaks: DiscountBreak[] | undefined, line = "offer with a discount"): string | null {
  if (!breaks?.some((qb) => Number(qb.discountValue) > 0)) {
    return `Add at least one ${line}. For example, buy 2 and get 10% off.`;
  }
  return null;
}

/** Why the product choice can't be saved, or null. `ids` is a list or its saved JSON text. */
export function productsError(selectionType: string, ids: unknown): string | null {
  if (selectionType === "ALL_PRODUCTS") return null;
  let list = ids;
  if (typeof ids === "string") {
    try {
      list = JSON.parse(ids);
    } catch {
      list = null;
    }
  }
  return Array.isArray(list) && list.length > 0
    ? null
    : "Select at least one product, or choose All products.";
}

/** Highest quantity a break covers: the max for a range, else its own quantity. */
export function lastQuantity(qb: Break): number {
  return qb.type === "QUANTITY_RANGE" ? Math.max(qb.quantity, qb.maxQuantity ?? 0) : qb.quantity;
}
