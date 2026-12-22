/**
 * @typedef {import("../generated/api").CartTransformRunInput} CartTransformRunInput
 * @typedef {import("../generated/api").CartTransformRunResult} CartTransformRunResult
 */

/**
 * Bundler – Cart Transform
 *
 * Mix & match bundles with "Show as one bundle line" turned on: the lines the
 * widget added as one bundle (same `_bundler_mm_group`) are merged into a
 * single bundle line under the bundle's hidden parent product, and the bundle
 * discount is applied as the merged line's price decrease. Checkout lists the
 * bundle's items under that line; stock is still taken from each item.
 *
 * Config (metafield bundler.config on the cart transform) is written by
 * app/utils/syncCartTransform.server.ts and only contains bundles that have
 * the option on.
 *
 * Lines are only merged while the bundle qualifies (enough items, within the
 * max). Otherwise they stay separate — exactly like the option being off.
 * Carts with subscription items are left alone: Shopify rejects merges there,
 * and the discount function discounts the separate lines instead.
 */

/** @type {CartTransformRunResult} */
const NO_CHANGES = { operations: [] };

/**
 * @param {CartTransformRunInput} input
 * @returns {CartTransformRunResult}
 */
export function cartTransformRun(input) {
  const configRaw = input.cartTransform?.metafield?.value;
  if (!configRaw) return NO_CHANGES;

  let config;
  try {
    config = JSON.parse(configRaw);
  } catch {
    return NO_CHANGES;
  }
  if (!config?.bundles || Object.keys(config.bundles).length === 0) return NO_CHANGES;

  const lines = input.cart.lines;
  if (lines.some((line) => line.sellingPlanAllocation)) return NO_CHANGES;

  const currencyRate = parseFloat(input.presentmentCurrencyRate) || 1;

  // bundleId|group → lines added together as one bundle
  const groups = new Map();
  for (const line of lines) {
    const group = line.mixMatchGroup?.value;
    const bundleId = line.bundleId?.value;
    if (!group || !bundleId) continue;
    const key = bundleId + '|' + group;
    if (!groups.has(key)) groups.set(key, { bundleId, group, lines: [] });
    groups.get(key).lines.push(line);
  }

  const operations = [];

  for (const { bundleId, group, lines: groupLines } of groups.values()) {
    const bundle = config.bundles[bundleId];
    if (!bundle?.parentVariantId) continue;

    const pool = bundle.products || {};
    const eligible = groupLines.filter((line) => {
      if (line.merchandise.__typename !== 'ProductVariant') return false;
      const productId = line.merchandise.product.id;
      if (!(productId in pool)) return false;
      const allowedVariants = pool[productId];
      return !allowedVariants || allowedVariants.includes(line.merchandise.id);
    });
    // Anything not in the pool means this isn't a clean bundle — leave it.
    // A single line (one variant picked N times) isn't merged either: merging
    // needs several lines, and the discount function still discounts it.
    if (eligible.length < 2 || eligible.length !== groupLines.length) continue;

    const count = eligible.reduce((sum, line) => sum + line.quantity, 0);
    const discount = resolveMixMatchDiscount(bundle, count);
    if (!discount) continue;

    const subtotal = round2(eligible.reduce(
      (sum, line) => sum + parseFloat(line.cost.amountPerQuantity.amount) * line.quantity,
      0,
    ));
    const amount = discountAmount(discount, subtotal, currencyRate);
    // Percentage of the bundle's total, so the merged line costs exactly what
    // the widget showed (the discount function uses the same math).
    const percentage = subtotal > 0 && amount > 0 ? Math.min(100, (amount / subtotal) * 100) : 0;

    /** @type {import("../generated/api").LinesMergeOperation} */
    const merge = {
      parentVariantId: bundle.parentVariantId,
      cartLines: eligible.map((line) => ({ cartLineId: line.id, quantity: line.quantity })),
      title: bundle.name || undefined,
      // Kept on the bundle line so analytics and the discount function can
      // still tell which bundle it is.
      attributes: [
        { key: '_bundler_bundle_id', value: bundleId },
        { key: '_bundler_mm_group', value: group },
      ],
    };
    if (bundle.image) merge.image = { url: bundle.image };
    if (percentage > 0) merge.price = { percentageDecrease: { value: round4(percentage) } };

    operations.push({ linesMerge: merge });
  }

  return { operations };
}

// ── Mirrors resolveMixMatchDiscount() in the discount function and
// app/utils/bundlePricing.ts — keep them in sync. ──

function resolveMixMatchDiscount(bundle, count) {
  if (bundle.maxItems && count > bundle.maxItems) return null;
  if (count < (bundle.minItems || 1)) return null;

  if (bundle.type === 'TIERED_MIX_MATCH') {
    let best = null;
    for (const tier of bundle.tiers || []) {
      if (tier.quantity > 0 && count >= tier.quantity && (!best || tier.quantity > best.quantity)) best = tier;
    }
    return best;
  }
  return { discountType: bundle.discountType, discountValue: bundle.discountValue };
}

function discountAmount(discount, subtotal, currencyRate) {
  if (!(discount.discountValue > 0)) return 0;
  let amount = 0;
  if (discount.discountType === 'PERCENTAGE') {
    amount = round2(subtotal * discount.discountValue / 100);
  } else if (discount.discountType === 'FIXED_AMOUNT') {
    amount = round2(discount.discountValue * currencyRate);
  } else if (discount.discountType === 'FIXED_PRICE') {
    amount = round2(subtotal - discount.discountValue * currencyRate);
  }
  return Math.max(0, Math.min(amount, subtotal));
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round4(n) {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}
