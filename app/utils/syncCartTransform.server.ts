import { ApiVersion } from "@shopify/shopify-app-remix/server";
import db from "../db.server";

// Must match `handle` in extensions/bundle-kit-cart-transform/shopify.extension.toml.
const CART_TRANSFORM_HANDLE = "bundle-kit-cart-transform";
const API_VERSION = ApiVersion.April26;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function gql(admin: any, query: string, variables: Record<string, unknown> = {}) {
  const res = await admin.graphql(query, { variables, apiVersion: API_VERSION });
  return res.json();
}

/**
 * Config read by the cart transform function: active mix & match bundles
 * that have "Show as one bundle line" on and a synced parent product.
 */
async function buildCartTransformConfig(shop: string) {
  const bundles = await db.bundle.findMany({
    where: {
      shop,
      status: "ACTIVE",
      bundleType: { in: ["MIX_MATCH", "TIERED_MIX_MATCH"] },
      mixMatchSettings: { displayAsBundleLine: true, parentVariantId: { not: null } },
    },
    include: {
      mixMatchSettings: true,
      mixMatchItems: { orderBy: { sortOrder: "asc" } },
      mixMatchTiers: true,
    },
  });

  const config: { bundles: Record<string, unknown> } = { bundles: {} };
  for (const bundle of bundles) {
    const s = bundle.mixMatchSettings;
    if (!s?.parentVariantId || bundle.mixMatchItems.length === 0) continue;

    // productGid → null (all variants) | allowed variant GIDs — same shape as
    // the discount function config.
    const products: Record<string, string[] | null> = {};
    for (const item of bundle.mixMatchItems) {
      let variantIds: string[] | null = null;
      try {
        const parsed = item.variantIds ? JSON.parse(item.variantIds) : null;
        if (Array.isArray(parsed) && parsed.length) variantIds = parsed;
      } catch {
        // Corrupt restriction → all variants.
      }
      products[`gid://shopify/Product/${item.productId}`] = variantIds;
    }

    config.bundles[bundle.id] = {
      type: bundle.bundleType,
      name: bundle.name,
      image: s.bundleImageUrl || bundle.mixMatchItems[0]?.imageUrl || null,
      parentVariantId: s.parentVariantId,
      minItems: s.minItems,
      maxItems: s.maxItems,
      discountType: s.discountType,
      discountValue: s.discountValue,
      tiers:
        bundle.bundleType === "TIERED_MIX_MATCH"
          ? bundle.mixMatchTiers.map((t) => ({
              quantity: t.quantity,
              discountType: t.discountType,
              discountValue: t.discountValue,
            }))
          : [],
      products,
    };
  }
  return config;
}

/**
 * Writes the config to the app's cart transform, registering the cart
 * transform on the shop the first time a bundle needs it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function syncCartTransformConfig(admin: any, shop: string) {
  const config = await buildCartTransformConfig(shop);
  const value = JSON.stringify(config);
  const metafield = { namespace: "bundler", key: "config", type: "json", value };

  const existing = await gql(
    admin,
    `#graphql
    query { cartTransforms(first: 10) { nodes { id functionId } } }`,
  );
  if (existing?.errors) {
    console.error("[Bundler] Cart transform lookup failed:", existing.errors);
    return;
  }
  const cartTransformId: string | undefined = existing?.data?.cartTransforms?.nodes?.[0]?.id;

  if (cartTransformId) {
    const json = await gql(
      admin,
      `#graphql
      mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`,
      { metafields: [{ ownerId: cartTransformId, ...metafield }] },
    );
    const errors = json?.data?.metafieldsSet?.userErrors;
    if (json?.errors || errors?.length) console.error("[Bundler] Cart transform config update failed:", json?.errors, errors);
    return;
  }

  // Nothing to merge yet — don't register a cart transform the shop doesn't need.
  if (Object.keys(config.bundles).length === 0) return;

  const json = await gql(
    admin,
    `#graphql
    mutation cartTransformCreate($functionHandle: String!, $metafields: [MetafieldInput!]) {
      cartTransformCreate(functionHandle: $functionHandle, blockOnFailure: false, metafields: $metafields) {
        cartTransform { id }
        userErrors { field message }
      }
    }`,
    { functionHandle: CART_TRANSFORM_HANDLE, metafields: [metafield] },
  );
  const errors = json?.data?.cartTransformCreate?.userErrors;
  if (json?.errors || errors?.length) {
    console.error(
      "[Bundler] Cart transform registration failed (deploy the extension / check the write_cart_transforms scope):",
      json?.errors,
      errors,
    );
  } else {
    console.log("[Bundler] Cart transform registered:", json?.data?.cartTransformCreate?.cartTransform?.id);
  }
}
