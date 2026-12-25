import prisma from "../db.server";
import { syncCartTransformConfig } from "./syncCartTransform.server";

const DISCOUNT_TITLES = ["Bundler Quantity Breaks", "Quantity Breaks"];
const DISCOUNT_CHECK_INTERVAL_MS = 5 * 60 * 1000;
// shop → when its discount was last checked or synced.
const lastDiscountCheck = new Map<string, number>();

/**
 * Builds a JSON config object from all active bundles for a shop.
 * Also returns the effective combinesWith (union across all bundles).
 */
async function buildBundleConfig(shop: string) {
  const bundles = await prisma.bundle.findMany({
    where: { shop, status: "ACTIVE" },
    include: {
      quantityBreaks: { orderBy: { sortOrder: "asc" } },
      discountCombination: true,
      classicBundleSettings: true,
      classicBundleItems: { orderBy: { sortOrder: "asc" } },
      mixMatchSettings: true,
      mixMatchItems: true,
      mixMatchTiers: true,
    },
  });

  const config: Record<string, any> = { bundles: {} };

  // Union of all bundles' combination settings
  const combinesWith = {
    productDiscounts: false,
    orderDiscounts:   false,
    shippingDiscounts: false,
  };

  for (const bundle of bundles) {
    // Standalone bundles are sold as their own synced Shopify product (see
    // syncStandaloneBundleProduct.server.ts) — price is baked in at save
    // time, so they never participate in the cart-time discount function.
    if (bundle.bundleType === "STANDALONE_BUNDLE") continue;

    if (bundle.bundleType === "MIX_MATCH" || bundle.bundleType === "TIERED_MIX_MATCH") {
      const s = bundle.mixMatchSettings;
      if (!s || bundle.mixMatchItems.length === 0) continue;

      // productGid → null (all variants) | allowed variant GIDs. The function
      // only discounts tagged cart lines whose product/variant is in here.
      const products: Record<string, string[] | null> = {};
      for (const item of bundle.mixMatchItems) {
        let variantIds: string[] | null = null;
        try {
          const parsed = item.variantIds ? JSON.parse(item.variantIds) : null;
          if (Array.isArray(parsed) && parsed.length) variantIds = parsed;
        } catch {
          // Corrupt restriction → treat as all variants.
        }
        products[`gid://shopify/Product/${item.productId}`] = variantIds;
      }

      config.bundles[bundle.id] = {
        type:          bundle.bundleType,
        name:          bundle.name,
        minItems:      s.minItems,
        maxItems:      s.maxItems,
        discountType:  s.discountType,
        discountValue: s.discountValue,
        tiers: bundle.bundleType === "TIERED_MIX_MATCH"
          ? bundle.mixMatchTiers.map((t) => ({
              quantity:      t.quantity,
              discountType:  t.discountType,
              discountValue: t.discountValue,
            }))
          : [],
        products,
        // Set when the cart transform merges this bundle into one bundle
        // line: that line is already priced, so no other discount may touch it.
        parentVariantId: s.displayAsBundleLine ? s.parentVariantId : null,
      };
      continue;
    }

    if (bundle.bundleType === "CLASSIC_BUNDLE") {
      // Needs at least two distinct products and a settings row to mean
      // anything to the function — skip incomplete/half-built bundles.
      if (!bundle.classicBundleSettings || bundle.classicBundleItems.length < 2) continue;

      config.bundles[bundle.id] = {
        type:          "CLASSIC_BUNDLE",
        name:          bundle.name,
        discountType:  bundle.classicBundleSettings.discountType,
        discountValue: bundle.classicBundleSettings.discountValue,
        items: bundle.classicBundleItems.map((item) => ({
          // Cart lines identify products by GID, so normalize here rather
          // than fuzzy-matching numeric vs GID inside the function.
          productId: `gid://shopify/Product/${item.productId}`,
          quantity:  item.quantity,
        })),
      };
      continue;
    }

    const breaks: Record<string, any> = {};
    for (const qb of bundle.quantityBreaks) {
      breaks[qb.id] = {
        discountType:  qb.discountType,
        discountValue: qb.discountValue,
        quantity:      qb.quantity,
        freeShipping:  qb.freeShipping,
        // Only ranges have a max: a fixed-quantity break may still store an old one.
        ...(qb.type === "QUANTITY_RANGE" && qb.maxQuantity ? { maxQuantity: qb.maxQuantity } : {}),
      };
    }
    config.bundles[bundle.id] = {
      type:                 "QUANTITY_BREAKS",
      name:                 bundle.name,
      title:                bundle.title,
      productSelectionType: bundle.productSelectionType,
      selectedProductIds:   bundle.selectedProductIds,
      breaks,
    };

    // Accumulate combinesWith — if ANY bundle enables it, enable it
    if (bundle.discountCombination?.productDiscounts)  combinesWith.productDiscounts  = true;
    if (bundle.discountCombination?.orderDiscounts)    combinesWith.orderDiscounts    = true;
    if (bundle.discountCombination?.shippingDiscounts) combinesWith.shippingDiscounts = true;
  }

  return { config, combinesWith };
}

/**
 * Sync bundle config to the Shopify Function's automatic discount.
 *
 * - If no discount exists yet → finds the function → creates the discount with metafield
 * - If discount exists → updates the metafield with new config
 */
export async function syncBundleConfigToDiscount(admin: any, shop: string) {
  // Shopify's search can miss a discount created seconds ago, so
  // restoreMissingDiscount() must not look again right after a sync.
  lastDiscountCheck.set(shop, Date.now());

  // Cart transform config changes with the same bundle edits (status, delete,
  // mix & match settings), so keep it in step from here.
  try {
    await syncCartTransformConfig(admin, shop);
  } catch (err) {
    console.error("[Bundler] Cart transform sync failed:", err);
  }

  const { config, combinesWith } = await buildBundleConfig(shop);
  const configJson = JSON.stringify(config);

  const DISCOUNT_TITLE = "Bundler Quantity Breaks";

  // ── Step 1: Check if our discount already exists (search both current and legacy title) ──
  async function findExistingDiscount(title: string) {
    const res = await admin.graphql(
      `#graphql
      query($query: String!) {
        discountNodes(first: 5, query: $query) {
          nodes {
            id
            discount {
              ... on DiscountAutomaticApp {
                title
                status
                appDiscountType { functionId }
              }
            }
            metafield(namespace: "bundler", key: "config") { id }
          }
        }
      }`,
      { variables: { query: `title:'${title}'` } }
    );
    const json = await res.json();
    // The search is not an exact match: never pick up another app's or the merchant's discount.
    const nodes: any[] = json?.data?.discountNodes?.nodes ?? [];
    return nodes.find((node) => node.discount?.title === title) ?? null;
  }

  // Search by current title first, then the old mismatched title as fallback
  const existingDiscount =
    (await findExistingDiscount(DISCOUNT_TITLE)) ??
    (await findExistingDiscount("Quantity Breaks"));

  // ── Step 2a: Discount exists → update metafield ──
  if (existingDiscount) {
    const existingTitle = (existingDiscount.discount as any)?.title ?? "unknown";
    console.log(`[Bundler] Found existing discount "${existingTitle}" (${existingDiscount.id}) → updating metafield`);

    const updateResponse = await admin.graphql(
      `#graphql
      mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            namespace
            key
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: existingDiscount.id,
              namespace: "bundler",
              key: "config",
              type: "json",
              value: configJson,
            },
          ],
        },
      }
    );
    const updateJson = await updateResponse.json();
    const errors = updateJson?.data?.metafieldsSet?.userErrors;
    if (errors?.length) {
      console.error("[Bundler] Metafield update errors:", errors);
    } else {
      console.log("[Bundler] Config metafield synced successfully");
    }

    // Also update combinesWith on the discount node itself
    // DiscountNode GID → DiscountAutomaticApp GID (same numeric ID, different type)
    const discountAppId = existingDiscount.id.replace("DiscountNode", "DiscountAutomaticApp");
    const combinesRes = await admin.graphql(
      `#graphql
      mutation discountAutomaticAppUpdate($id: ID!, $automaticAppDiscount: DiscountAutomaticAppInput!) {
        discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $automaticAppDiscount) {
          userErrors { field message }
        }
      }`,
      {
        variables: {
          id: discountAppId,
          automaticAppDiscount: { combinesWith },
        },
      }
    );
    const combinesJson = await combinesRes.json();
    const combinesErrors = combinesJson?.data?.discountAutomaticAppUpdate?.userErrors;
    if (combinesErrors?.length) {
      console.error("[Bundler] combinesWith update errors:", combinesErrors);
    } else {
      console.log("[Bundler] combinesWith synced:", combinesWith);
    }
    return;
  }

  // ── Step 2b: No discount exists → find function → create discount ──
  console.log("[Bundler] No existing discount found. Looking for function...");

  const functionsResponse = await admin.graphql(
    `#graphql
    query {
      shopifyFunctions(first: 25) {
        nodes {
          id
          title
          apiType
          app {
            handle
          }
        }
      }
    }`
  );
  const functionsJson = await functionsResponse.json();
  const allFunctions = functionsJson?.data?.shopifyFunctions?.nodes || [];

  // Log for debugging
  console.log(
    "[Bundler] Available functions:",
    allFunctions.map((f: any) => `${f.title} (${f.apiType})`)
  );

  // Find our discount function — match flexibly by title
  const bundleFunction = allFunctions.find(
    (fn: any) =>
      fn.title?.toLowerCase().includes("bundle-kit-discount") ||
      fn.title?.toLowerCase().includes("bundle kit discount")
  );

  if (!bundleFunction) {
    console.error(
      "[Bundler] Discount function not found. Deploy extension first with 'shopify app deploy'."
    );
    return;
  }

  console.log("[Bundler] Found function:", bundleFunction.title, "→", bundleFunction.id);

  // Create automatic discount — follows Shopify docs pattern exactly
  const createResponse = await admin.graphql(
    `#graphql
    mutation discountAutomaticAppCreate($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        userErrors {
          field
          message
        }
        automaticAppDiscount {
          discountId
          title
          status
          appDiscountType {
            appKey
            functionId
          }
          combinesWith {
            orderDiscounts
            productDiscounts
            shippingDiscounts
          }
        }
      }
    }`,
    {
      variables: {
        automaticAppDiscount: {
          title: DISCOUNT_TITLE,
          functionId: bundleFunction.id,
          startsAt: new Date().toISOString(),
          discountClasses: ["PRODUCT"],
          combinesWith,
          metafields: [
            {
              namespace: "bundler",
              key: "config",
              type: "json",
              value: configJson,
            },
          ],
        },
      },
    }
  );
  const createJson = await createResponse.json();
  const createErrors = createJson?.data?.discountAutomaticAppCreate?.userErrors;

  if (createErrors?.length) {
    console.error("[Bundler] Discount create errors:", createErrors);
  } else {
    console.log(
      "[Bundler] Discount created:",
      createJson?.data?.discountAutomaticAppCreate?.automaticAppDiscount?.title
    );
  }
}

/**
 * Creates the discount again if it is gone from the store while the shop still
 * has active bundles that need it. Runs when the app is opened. Never throws.
 */
export async function restoreMissingDiscount(admin: any, shop: string) {
  if (Date.now() - (lastDiscountCheck.get(shop) ?? 0) < DISCOUNT_CHECK_INTERVAL_MS) return;
  lastDiscountCheck.set(shop, Date.now());

  try {
    // Standalone bundles are sold as their own product and need no discount.
    const needsDiscount = await prisma.bundle.count({
      where: { shop, status: "ACTIVE", bundleType: { not: "STANDALONE_BUNDLE" } },
    });
    if (needsDiscount === 0) return;

    const res = await admin.graphql(
      `#graphql
      query($query: String!) {
        discountNodes(first: 20, query: $query) {
          nodes { id discount { ... on DiscountAutomaticApp { title } } }
        }
      }`,
      { variables: { query: DISCOUNT_TITLES.map((title) => `title:'${title}'`).join(" OR ") } }
    );
    const json = await res.json();
    const nodes: any[] | undefined = json?.data?.discountNodes?.nodes;
    // No clear answer from Shopify → don't risk creating a second discount.
    if (json?.errors || !nodes) return;
    if (nodes.some((node) => DISCOUNT_TITLES.includes(node.discount?.title))) return;

    console.log(`[Bundler] Discount missing for ${shop} → creating it again`);
    await syncBundleConfigToDiscount(admin, shop);
  } catch (err) {
    console.error("[Bundler] Discount check failed:", err);
  }
}

/**
 * Deletes the Shopify automatic discount (both possible titles).
 * Call this when all bundles for a shop are deleted.
 */
export async function deleteShopifyDiscount(admin: any, shop: string) {
  // No active bundles left → the cart transform config must empty out too.
  try {
    await syncCartTransformConfig(admin, shop);
  } catch (err) {
    console.error("[Bundler] Cart transform sync failed:", err);
  }

  const TITLES = ["Bundler Quantity Breaks", "Quantity Breaks"];

  for (const title of TITLES) {
    const searchRes = await admin.graphql(
      `#graphql
      query($query: String!) {
        discountNodes(first: 5, query: $query) {
          nodes { id discount { ... on DiscountAutomaticApp { title } } }
        }
      }`,
      { variables: { query: `title:'${title}'` } }
    );
    const searchJson = await searchRes.json();
    const nodes: any[] = searchJson?.data?.discountNodes?.nodes ?? [];

    for (const node of nodes) {
      const deleteRes = await admin.graphql(
        `#graphql
        mutation discountAutomaticDelete($id: ID!) {
          discountAutomaticDelete(id: $id) {
            deletedAutomaticDiscountId
            userErrors { field message }
          }
        }`,
        { variables: { id: node.id } }
      );
      const deleteJson = await deleteRes.json();
      const errors = deleteJson?.data?.discountAutomaticDelete?.userErrors;
      if (errors?.length) {
        console.error("[Bundler] Discount delete errors:", errors);
      } else {
        console.log(`[Bundler] Deleted discount "${title}" (${node.id})`);
      }
    }
  }
}

