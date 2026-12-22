// Shared bundle-total calculation used by both the admin editor preview and
// the storefront bundle page. The Shopify Function is the source of truth for
// the price actually charged at checkout — this is display-only math.
export function calcBundleTotal(
  items: Array<{ price: number; defaultQuantity: number }>,
  discountType: string,
  discountValue: number,
) {
  const subtotal = items.reduce((sum, i) => sum + i.price * (i.defaultQuantity || 0), 0);
  if (!discountValue) return { subtotal, final: subtotal };

  let final = subtotal;
  if (discountType === "PERCENTAGE") {
    final = subtotal * (1 - discountValue / 100);
  } else if (discountType === "FIXED_AMOUNT") {
    final = subtotal - discountValue;
  } else if (discountType === "FIXED_PRICE") {
    final = discountValue;
  }
  return { subtotal, final: Math.max(0, final) };
}

export type MixMatchTierInput = { quantity: number; discountType: string; discountValue: number };

// Picks the discount a Mix & Match selection qualifies for.
// MIX_MATCH: one discount once minItems is reached (and maxItems not exceeded).
// TIERED_MIX_MATCH: the highest tier whose quantity <= selected item count.
export function resolveMixMatchDiscount(
  itemCount: number,
  bundleType: string,
  rules: { minItems: number; maxItems: number | null; discountType: string; discountValue: number },
  tiers: MixMatchTierInput[],
) {
  if (rules.maxItems && itemCount > rules.maxItems) return null;
  // Same for both types (and in the widget / discount function): nothing below minItems.
  if (itemCount < (rules.minItems || 1)) return null;

  if (bundleType === "TIERED_MIX_MATCH") {
    const tier = [...tiers]
      .filter((t) => t.quantity > 0 && itemCount >= t.quantity)
      .sort((a, b) => b.quantity - a.quantity)[0];
    return tier ? { discountType: tier.discountType, discountValue: tier.discountValue } : null;
  }

  return { discountType: rules.discountType, discountValue: rules.discountValue };
}

export function calcMixMatchTotal(
  prices: number[],
  bundleType: string,
  rules: { minItems: number; maxItems: number | null; discountType: string; discountValue: number },
  tiers: MixMatchTierInput[],
) {
  const discount = resolveMixMatchDiscount(prices.length, bundleType, rules, tiers);
  const { subtotal, final } = calcBundleTotal(
    prices.map((price) => ({ price, defaultQuantity: 1 })),
    discount?.discountType || "PERCENTAGE",
    discount?.discountValue || 0,
  );
  return { subtotal, final, unlocked: !!discount };
}
