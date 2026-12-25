// Rules shared by every number field: nothing in the app can be negative.

/** Typed or pasted text as a whole number without a sign ("-12" becomes "12"). */
export function cleanWhole(value: string): string {
  return value.split(".")[0].replace(/\D/g, "");
}

/** Same, but keeps decimals ("-9.99" becomes "9.99"). */
export function cleanDecimal(value: string): string {
  return value.replace(/[^\d.]/g, "");
}

/** Whole number of 1 or more, for saving quantities and priorities. */
export function atLeastOne(value: unknown): number {
  return Math.max(1, parseInt(String(value), 10) || 1);
}

/** Why a discount can't be saved as entered, or undefined if it's fine. */
export function discountError(discountType: string, value: unknown): string | undefined {
  const amount = parseFloat(String(value)) || 0;
  if (amount < 0) return "Discount can't be less than 0.";
  if (discountType === "PERCENTAGE" && amount > 100) return "Discount can't be more than 100%.";
  return undefined;
}

/** Set when a discount or bundle price is empty or 0, so it would do nothing. */
export function missingDiscountError(discountType: string, value: unknown): string | undefined {
  if (parseFloat(String(value)) > 0) return undefined;
  return discountType === "FIXED_PRICE"
    ? "Enter the price customers pay for the bundle."
    : "Enter a discount more than 0. For example, 10.";
}

/** Keeps "-", "+" and "e" out of number inputs, which browsers accept there. */
export function blockSignKeys(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return; // e.g. zoom out
  const target = event.target;
  if (
    target instanceof HTMLInputElement &&
    target.type === "number" &&
    ["-", "+", "e", "E"].includes(event.key)
  ) {
    event.preventDefault();
  }
}
