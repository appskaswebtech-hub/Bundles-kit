/** Prisma `_count` select needed by bundleSummary(). */
export const bundleSummaryCount = {
  select: {
    quantityBreaks: true,
    standaloneBundleItems: true,
    classicBundleItems: true,
    mixMatchItems: true,
  },
} as const;

type SummaryBundle = {
  name: string;
  bundleType: string;
  _count: Record<keyof typeof bundleSummaryCount.select, number>;
};

/**
 * Subtitle for a bundle in the admin lists: the number of products for
 * product-based bundles, the number of breaks for quantity/volume bundles.
 */
export function bundleSummary({ name, bundleType, _count }: SummaryBundle) {
  let products: number;
  switch (bundleType) {
    case "CLASSIC_BUNDLE":
      products = _count.classicBundleItems;
      break;
    case "MIX_MATCH":
    case "TIERED_MIX_MATCH":
      products = _count.mixMatchItems;
      break;
    case "STANDALONE_BUNDLE":
      products = _count.standaloneBundleItems;
      break;
    default:
      return `${_count.quantityBreaks} ${name}`;
  }
  return `${products} product${products === 1 ? "" : "s"}`;
}
