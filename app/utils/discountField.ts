/**
 * Label, unit and hint of a quantity break's value field, which means something
 * different for each discount type. Mirrors the math in the discount function.
 */
export function discountValueField(
  discountType: string,
  discountValue: number,
  quantity: number,
): { label: string; suffix: string; helpText?: string } {
  const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
  const several = quantity > 1 && discountValue > 0;

  switch (discountType) {
    case "FIXED_PRICE":
      return {
        label: "Price per item",
        suffix: "$",
        helpText: several
          ? `Each item costs ${money(discountValue)}, so ${quantity} items cost ${money(discountValue * quantity)}.`
          : "What the customer pays for each item.",
      };
    case "FIXED_AMOUNT":
      return {
        label: "Amount off the total",
        suffix: "$",
        helpText: several
          ? `${money(discountValue)} off the total for ${quantity} items, not off each item.`
          : "Taken off the total for this quantity.",
      };
    default:
      return { label: "Percentage off", suffix: "%" };
  }
}
