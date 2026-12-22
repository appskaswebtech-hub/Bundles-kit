// Shared by the Classic and Standalone bundle edit pages (client + server).

export const MIN_BUNDLE_PRODUCTS = 2;

export const MIN_BUNDLE_PRODUCTS_MESSAGE = `Please select at least ${MIN_BUNDLE_PRODUCTS} products to create a bundle.`;

// Standalone bundles sync to a real Shopify product, so a single component is allowed.
export const MIN_STANDALONE_BUNDLE_PRODUCTS = 1;

export const MIN_STANDALONE_BUNDLE_PRODUCTS_MESSAGE = "Please select at least 1 product to create a bundle.";

/** Number of distinct products in the bundle (quantity of one product doesn't count). */
export function countBundleProducts(items: Array<{ productId?: string | null }> | null | undefined) {
  return new Set((items || []).map((i) => i?.productId).filter(Boolean)).size;
}

export function hasEnoughBundleProducts(
  items: Array<{ productId?: string | null }> | null | undefined,
  min: number = MIN_BUNDLE_PRODUCTS,
) {
  return countBundleProducts(items) >= min;
}
