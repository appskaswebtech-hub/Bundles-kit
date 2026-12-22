import type { MixMatchItem, MixMatchSettings, MixMatchTier } from "@prisma/client";

export const MIX_MATCH_TYPES = ["MIX_MATCH", "TIERED_MIX_MATCH"];

export const isMixMatchType = (bundleType: string) => MIX_MATCH_TYPES.includes(bundleType);

// Prisma include for everything the storefront needs from a mix & match bundle.
export const mixMatchInclude = {
  mixMatchSettings: true,
  mixMatchItems: { orderBy: { sortOrder: "asc" as const } },
  mixMatchTiers: { orderBy: { quantity: "asc" as const } },
};

// Storefront payload. Only ids/handles are sent for products — the widget
// loads live variants, prices and stock from /products/<handle>.js so they are
// always current and in the buyer's currency.
export function serializeMixMatch(bundle: {
  mixMatchSettings: MixMatchSettings | null;
  mixMatchItems: MixMatchItem[];
  mixMatchTiers: MixMatchTier[];
}) {
  const s = bundle.mixMatchSettings;
  if (!s) return null;

  return {
    description: s.description,
    minItems: s.minItems,
    maxItems: s.maxItems,
    allowDuplicates: s.allowDuplicates,
    discountType: s.discountType,
    discountValue: s.discountValue,
    progressText: s.progressText,
    completeText: s.completeText,
    totalPriceTemplate: s.totalPriceTemplate,
    ctaButtonText: s.ctaButtonText,
    textUnderCta: s.textUnderCta,
    tiers: bundle.mixMatchTiers.map((t) => ({
      quantity: t.quantity,
      discountType: t.discountType,
      discountValue: t.discountValue,
      label: t.label,
    })),
    items: bundle.mixMatchItems
      .filter((i) => i.productHandle)
      .map((i) => ({
        productId: i.productId,
        handle: i.productHandle,
        title: i.title,
        image: i.imageUrl,
        // Stored as GIDs; /products/<handle>.js uses numeric ids. Null = all variants.
        variantIds: parseVariantIds(i.variantIds),
      })),
  };
}

function parseVariantIds(raw: string | null) {
  if (!raw) return null;
  try {
    const ids = JSON.parse(raw);
    return Array.isArray(ids) && ids.length ? ids.map((id: string) => String(id).split("/").pop()) : null;
  } catch {
    return null;
  }
}
