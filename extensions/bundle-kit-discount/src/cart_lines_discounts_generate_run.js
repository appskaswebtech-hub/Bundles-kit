import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Bundler – Discount Function
 *
 * Reads bundle config from metafield. Cart lines are grouped by product
 * first, because the same product can end up split across multiple cart
 * lines. Each line entry tracks a shared `remaining` quantity counter so
 * classic bundles and quantity breaks never double-discount the same units:
 * classic bundles claim their share first (pass 1), then quantity breaks
 * consume whatever is left over (pass 2).
 *
 * ── Classic bundles (combo of different products) ──
 * A classic bundle discounts a *set* of specific products bought together
 * (e.g. product A + product B), not quantity tiers of one product. For each
 * classic bundle:
 *   1. Check every required product is present in the cart in at least the
 *      required quantity; the number of complete "sets" is the minimum of
 *      (cart quantity / required quantity) across all required products.
 *   2. Allocate each product's required quantity (× sets) from its cart
 *      lines, using each line's real current price — never the price
 *      stored in our own config — so the discount always matches what the
 *      customer is actually being charged.
 *   3. Split the bundle's discount (percentage / fixed amount / fixed
 *      total price) across the participating products. Percentage discounts
 *      apply identically to every item — the math is the same whether you
 *      take X% off each item or X% off the sum. Fixed-amount/fixed-price
 *      discounts are prorated across items by their share of the bundle's
 *      original price, so a $60 item contributes proportionally more of a
 *      flat discount than a $10 item.
 *
 * ── Quantity breaks (tiered discount on one product) ──
 * Each cart line is matched against the break table on its own first, so an
 * option added from the widget gets the discount shown for it no matter what
 * order the options were added in. Units no line could use by itself are then
 * pooled across the product's lines and matched again.
 *
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  const hasProductDiscountClass = input.discount.discountClasses.includes(
    DiscountClass.Product,
  );

  if (!hasProductDiscountClass || !input.cart.lines.length) {
    return { operations: [] };
  }

  // Parse bundle config from metafield
  const configRaw = input.discount.metafield?.value;
  if (!configRaw) {
    return { operations: [] };
  }

  let config;
  try {
    config = JSON.parse(configRaw);
  } catch {
    return { operations: [] };
  }

  if (!config.bundles || Object.keys(config.bundles).length === 0) {
    return { operations: [] };
  }

  // Config money values (fixed amounts / fixed prices) are stored in the
  // shop's base currency, but cart line costs and the amounts we return are
  // in the buyer's presentment currency. Convert config values with this
  // rate. Base-currency carts have a rate of 1, so they behave as before.
  const currencyRate = parseFloat(input.presentmentCurrencyRate) || 1;

  // Group cart lines by product ID. Each entry carries a shared `remaining`
  // counter so classic bundles (pass 1) and quantity breaks (pass 2) draw
  // from the same pool without discounting the same unit twice.
  const groupsByProduct = new Map();
  for (const line of input.cart.lines) {
    const productId = line.merchandise?.product?.id;
    if (!productId) continue;
    if (!groupsByProduct.has(productId)) {
      groupsByProduct.set(productId, []);
    }
    groupsByProduct.get(productId).push({ line, remaining: line.quantity });
  }

  const entriesByLineId = new Map();
  for (const entries of groupsByProduct.values()) {
    for (const entry of entries) entriesByLineId.set(entry.line.id, entry);
  }

  const candidates = [];

  // ── Pass 0: mix & match bundles ──
  // Runs first: these lines were added as one bundle by the widget, so they
  // must not also be picked up by classic bundles or quantity breaks.
  candidates.push(...matchMixMatchBundles(config, input.cart.lines, entriesByLineId, currencyRate));

  // ── Pass 1: classic bundles ──
  for (const bundleId of Object.keys(config.bundles)) {
    const bundle = config.bundles[bundleId];
    if (bundle.type !== 'CLASSIC_BUNDLE') continue;
    candidates.push(...matchClassicBundle(bundleId, bundle, groupsByProduct, currencyRate));
  }

  // ── Pass 2: quantity breaks ──
  for (const [, entries] of groupsByProduct) {
    candidates.push(...matchQuantityBreaks(config, entries, currencyRate));
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates: candidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}

/**
 * Finds how many complete sets of a classic bundle are present in the cart
 * and builds discount candidates for the products that make it up.
 */
function matchClassicBundle(bundleId, bundle, groupsByProduct, currencyRate) {
  const items = bundle.items || [];
  if (items.length < 2 || !(bundle.discountValue > 0)) return [];

  // How many complete sets can this cart currently assemble?
  let bundleSets = Infinity;
  for (const item of items) {
    const entries = groupsByProduct.get(item.productId) || [];
    const available = entries.reduce((sum, e) => sum + e.remaining, 0);
    bundleSets = Math.min(bundleSets, Math.floor(available / item.quantity));
  }
  if (!isFinite(bundleSets) || bundleSets < 1) return [];

  // Allocate each product's required quantity (across however many lines
  // it's split into) using each line's real price, and total it up.
  const perItem = [];
  let bundleOriginalTotal = 0;
  for (const item of items) {
    // Lines added by this bundle's own widget first, then untagged lines, and
    // only then lines another widget added — so a "Buy 4" line isn't broken up
    // while this bundle's own line is available.
    const rank = ({ line }) =>
      line.bundleId?.value === bundleId ? 0 : line.bundleId?.value ? 2 : 1;
    const entries = [...(groupsByProduct.get(item.productId) || [])].sort(
      (a, b) => rank(a) - rank(b),
    );
    let toAllocate = item.quantity * bundleSets;
    const targets = [];
    let totalOriginal = 0;

    for (const entry of entries) {
      if (toAllocate <= 0) break;
      if (entry.remaining <= 0) continue;

      const allocated = Math.min(entry.remaining, toAllocate);
      targets.push({ cartLine: { id: entry.line.id, quantity: allocated } });
      const unitPrice = parseFloat(entry.line.cost.amountPerQuantity?.amount || '0');
      totalOriginal += unitPrice * allocated;
      entry.remaining -= allocated;
      toAllocate -= allocated;
    }

    // Couldn't actually allocate this item's share (shouldn't happen given
    // the bundleSets check above, but bail safely if it does).
    if (targets.length === 0 || toAllocate > 0) return [];

    perItem.push({ targets, totalOriginal });
    bundleOriginalTotal += totalOriginal;
  }

  if (bundleOriginalTotal <= 0) return [];

  const candidates = [];

  if (bundle.discountType === 'PERCENTAGE') {
    // Same percentage off every item is mathematically identical to that
    // percentage off the combined total, so no proration needed.
    for (const { targets } of perItem) {
      candidates.push({
        message: bundle.name || 'Bundle discount',
        targets,
        value: { percentage: { value: bundle.discountValue } },
      });
    }
    return candidates;
  }

  let totalDiscount = 0;
  if (bundle.discountType === 'FIXED_AMOUNT') {
    totalDiscount = bundle.discountValue * currencyRate * bundleSets;
  } else if (bundle.discountType === 'FIXED_PRICE') {
    totalDiscount = bundleOriginalTotal - bundle.discountValue * currencyRate * bundleSets;
  } else {
    return [];
  }
  if (totalDiscount <= 0) return [];

  // Prorate the flat discount across items by their share of the total —
  // a pricier item absorbs proportionally more of the discount.
  for (const { targets, totalOriginal } of perItem) {
    if (totalOriginal <= 0) continue;
    const itemDiscount = totalDiscount * (totalOriginal / bundleOriginalTotal);
    if (itemDiscount <= 0) continue;
    candidates.push({
      message: bundle.name || 'Bundle discount',
      targets,
      value: { fixedAmount: { amount: itemDiscount } },
    });
  }
  return candidates;
}

function isMixMatchType(type) {
  return type === 'MIX_MATCH' || type === 'TIERED_MIX_MATCH';
}

/**
 * Picks the discount a mix & match selection of `count` items qualifies for.
 * Mirrors resolveMixMatchDiscount() in app/utils/bundlePricing.ts and the
 * storefront widget (mix-match.js).
 */
function resolveMixMatchDiscount(bundle, count) {
  if (bundle.maxItems && count > bundle.maxItems) return null;

  if (bundle.type === 'TIERED_MIX_MATCH') {
    const tiers = (bundle.tiers || []).filter((t) => t.quantity > 0);
    const firstTier = Math.min(...tiers.map((t) => t.quantity));
    if (!tiers.length || count < Math.max(bundle.minItems || 1, firstTier)) return null;
    let best = null;
    for (const tier of tiers) {
      if (count >= tier.quantity && (!best || tier.quantity > best.quantity)) best = tier;
    }
    return best;
  }

  if (count < (bundle.minItems || 1)) return null;
  return { discountType: bundle.discountType, discountValue: bundle.discountValue };
}

/**
 * Mix & match bundles. The widget tags every line of one bundle with the
 * same `_bundler_mm_group` (plus `_bundler_bundle_id`), so lines are grouped
 * by that tag rather than by product. Only lines whose product/variant is in
 * the bundle's pool count — a hand-made property on another product earns
 * nothing. Lines that receive the discount are fully claimed (remaining = 0)
 * so later passes never discount them twice.
 *
 * The discount is sent as one fixed amount spread across the group's lines
 * (appliesToEachItem: false), computed exactly like the widget so checkout
 * matches the total the customer saw.
 */
function matchMixMatchBundles(config, lines, entriesByLineId, currencyRate) {
  const groups = new Map();
  for (const line of lines) {
    const group = line.mixMatchGroup?.value;
    const bundleId = line.bundleId?.value;
    if (!group || !bundleId) continue;
    const key = bundleId + '|' + group;
    if (!groups.has(key)) groups.set(key, { bundleId, lines: [] });
    groups.get(key).lines.push(line);
  }

  const candidates = [];

  for (const { bundleId, lines: groupLines } of groups.values()) {
    const bundle = config.bundles[bundleId];
    if (!bundle || !isMixMatchType(bundle.type)) continue;

    // Merged by the cart transform into one bundle line, which already has
    // the bundle price — claim it so no other discount stacks on top.
    const mergedLines = groupLines.filter(
      (line) => bundle.parentVariantId && line.merchandise?.id === bundle.parentVariantId,
    );
    if (mergedLines.length) {
      for (const line of mergedLines) {
        const entry = entriesByLineId.get(line.id);
        if (entry) entry.remaining = 0;
      }
      continue;
    }

    const pool = bundle.products || {};
    const eligible = groupLines.filter((line) => {
      const productId = line.merchandise?.product?.id;
      if (!productId || !(productId in pool)) return false;
      const allowedVariants = pool[productId];
      return !allowedVariants || allowedVariants.includes(line.merchandise.id);
    });

    const count = eligible.reduce((sum, line) => sum + line.quantity, 0);
    const discount = resolveMixMatchDiscount(bundle, count);
    if (!discount || !(discount.discountValue > 0)) continue;

    const subtotal = round2(eligible.reduce(
      (sum, line) => sum + parseFloat(line.cost.amountPerQuantity?.amount || '0') * line.quantity,
      0,
    ));
    if (subtotal <= 0) continue;

    let amount = 0;
    if (discount.discountType === 'PERCENTAGE') {
      amount = round2(subtotal * discount.discountValue / 100);
    } else if (discount.discountType === 'FIXED_AMOUNT') {
      amount = round2(discount.discountValue * currencyRate);
    } else if (discount.discountType === 'FIXED_PRICE') {
      amount = round2(subtotal - discount.discountValue * currencyRate);
    }
    amount = Math.min(amount, subtotal);
    if (amount <= 0) continue;

    candidates.push({
      message: bundle.name || 'Bundle discount',
      targets: eligible.map((line) => ({ cartLine: { id: line.id, quantity: line.quantity } })),
      value: { fixedAmount: { amount, appliesToEachItem: false } },
    });

    for (const line of eligible) {
      const entry = entriesByLineId.get(line.id);
      if (entry) entry.remaining = 0;
    }
  }

  return candidates;
}

/**
 * Applies tiered quantity-break discounts to one product's cart lines,
 * consuming whatever quantity is still `remaining` after classic bundles
 * have claimed their share.
 */
function matchQuantityBreaks(config, entries, currencyRate) {
  const applicableBundles = [];
  for (const bundleId of Object.keys(config.bundles)) {
    const bundle = config.bundles[bundleId];
    if (bundle.type === 'CLASSIC_BUNDLE' || isMixMatchType(bundle.type)) continue;

    if (bundle.productSelectionType === 'SPECIFIC_PRODUCTS') {
      const productId = entries[0]?.line.merchandise?.product?.id;
      if (!productId) continue;
      let selectedIds = [];
      try {
        selectedIds = typeof bundle.selectedProductIds === 'string'
          ? JSON.parse(bundle.selectedProductIds)
          : (bundle.selectedProductIds || []);
      } catch {
        continue;
      }
      const matches = selectedIds.some(id =>
        String(id) === String(productId) ||
        productId.includes(String(id))
      );
      if (!matches) continue;
    }
    // ALL_PRODUCTS → applies to everything

    applicableBundles.push({ ...bundle, id: bundleId });
  }

  if (applicableBundles.length === 0) return [];

  const candidates = [];
  // Every line on its own first, so one line's tier never takes units from
  // another line (cart order would then decide who gets which discount).
  for (const entry of entries) {
    // The bundle the customer picked in the widget wins over any other bundle
    // that also covers this product, so they pay the price they were shown.
    const picked = applicableBundles.filter((b) => b.id === entry.line.bundleId?.value);
    if (picked.length) candidates.push(...allocateBreaks(picked, [entry], currencyRate));
    candidates.push(...allocateBreaks(applicableBundles, [entry], currencyRate));
  }
  // Then whatever is left over, pooled (e.g. two variants with 1 unit each).
  candidates.push(...allocateBreaks(applicableBundles, entries, currencyRate));
  return candidates;
}

/**
 * Repeatedly applies the highest break that fits the entries' remaining
 * quantity, until no break fits any more.
 */
function allocateBreaks(applicableBundles, entries, currencyRate) {
  const candidates = [];
  let remainingQty = entries.reduce((sum, e) => sum + e.remaining, 0);

  while (remainingQty > 0) {
    // "Best" = highest quantity that is <= remainingQty
    let bestDiscount = null;
    for (const bundle of applicableBundles) {
      const breaks = bundle.breaks || {};
      for (const breakId of Object.keys(breaks)) {
        const brk = breaks[breakId];
        if (brk.quantity <= remainingQty && brk.discountValue > 0) {
          if (
            !bestDiscount ||
            brk.quantity > bestDiscount.quantity ||
            (brk.quantity === bestDiscount.quantity && brk.discountValue > bestDiscount.discountValue)
          ) {
            bestDiscount = { ...brk, bundleName: bundle.name };
          }
        }
      }
    }

    if (!bestDiscount || bestDiscount.quantity <= 0) break;

    // A quantity range covers every unit up to its max; a fixed break covers
    // exactly its own quantity.
    const units = Math.min(
      remainingQty,
      Math.max(bestDiscount.quantity, bestDiscount.maxQuantity || 0),
    );

    // Allocate those units across the group's remaining lines.
    const targets = [];
    let fixedPriceTotal = 0;
    let tierOriginalTotal = 0;
    let toAllocate = units;

    for (const entry of entries) {
      if (toAllocate <= 0) break;
      if (entry.remaining <= 0) continue;

      const allocated = Math.min(entry.remaining, toAllocate);
      targets.push({ cartLine: { id: entry.line.id, quantity: allocated } });
      entry.remaining -= allocated;
      toAllocate -= allocated;

      const originalPerItem = parseFloat(entry.line.cost.amountPerQuantity?.amount || '0');
      tierOriginalTotal += originalPerItem * allocated;

      if (bestDiscount.discountType === 'FIXED_PRICE') {
        const discountPerItem = originalPerItem - bestDiscount.discountValue * currencyRate;
        if (discountPerItem > 0) {
          fixedPriceTotal += discountPerItem * allocated;
        }
      }
    }

    if (targets.length === 0) break;

    let value;
    if (bestDiscount.discountType === 'PERCENTAGE') {
      // Send the exact discount amount for the whole tier instead of a
      // percentage. With a percentage, Shopify rounds the discount per unit
      // (e.g. 22% of €18.95 = 4.169 → 4.16 × 5 = 20.80), so the cart drifts
      // a few cents from the widget. Taking the percentage of the tier total
      // (94.75 × 22% = 20.845 → 20.85) matches the widget in every currency.
      // Round the tier total to cents first, exactly like the widget does.
      tierOriginalTotal = round2(tierOriginalTotal);
      const percentageAmount = round2(tierOriginalTotal * bestDiscount.discountValue / 100);
      if (percentageAmount > 0) {
        value = { fixedAmount: { amount: Math.min(percentageAmount, tierOriginalTotal) } };
      } else {
        // No usable line price; fall back to the old behavior.
        value = { percentage: { value: bestDiscount.discountValue } };
      }
    } else if (bestDiscount.discountType === 'FIXED_AMOUNT') {
      value = { fixedAmount: { amount: round2(bestDiscount.discountValue * currencyRate) } };
    } else if (bestDiscount.discountType === 'FIXED_PRICE') {
      if (fixedPriceTotal <= 0) {
        remainingQty -= units;
        continue;
      }
      value = { fixedAmount: { amount: fixedPriceTotal } };
    } else {
      remainingQty -= units;
      continue;
    }

    candidates.push({
      message: bestDiscount.bundleName || 'Bundle discount',
      targets: targets,
      value: value,
    });

    remainingQty -= units;
  }

  return candidates;
}

/** Rounds a money amount to 2 decimals (half up). */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
