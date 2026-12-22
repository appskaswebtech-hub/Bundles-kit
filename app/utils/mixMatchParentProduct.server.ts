import { ApiVersion } from "@shopify/shopify-app-remix/server";
import db from "../db.server";
import { publishToAllChannels } from "./syncStandaloneBundleProduct.server";

// The parent product is the variant a mix & match bundle's cart lines are
// merged under (cart transform linesMerge) when "Show as one bundle line" is
// on. It is UNLISTED: active, but hidden from search, collections and
// recommendations. UNLISTED needs API 2025-10+, newer than the app's default
// version, so these calls pin their own version.
const PARENT_API_VERSION = ApiVersion.April26;

const PRODUCT_SET_MUTATION = `#graphql
  mutation mixMatchParentSet($input: ProductSetInput!) {
    productSet(input: $input, synchronous: true) {
      product { id variants(first: 1) { nodes { id } } }
      userErrors { field message code }
    }
  }`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function gql(admin: any, query: string, variables: Record<string, unknown>) {
  const res = await admin.graphql(query, { variables, apiVersion: PARENT_API_VERSION });
  return res.json();
}

/**
 * Creates, updates or removes a mix & match bundle's parent product so it
 * matches the saved settings. Call after the bundle has been saved.
 *
 * @param price   Shown only if someone opens the unlisted product directly;
 *                merged bundle lines are priced from their items. Uses the sum
 *                of the pool's prices so a direct purchase is never a loss.
 * @param imageChanged  Re-upload the image only when it changed, so saving
 *                doesn't pile up duplicate media on the product.
 */
export async function syncMixMatchParentProduct(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  bundleId: string,
  { price, imageChanged }: { price: number; imageChanged: boolean },
): Promise<{ error?: string }> {
  const bundle = await db.bundle.findUnique({
    where: { id: bundleId },
    include: { mixMatchSettings: true, mixMatchItems: { orderBy: { sortOrder: "asc" }, take: 1 } },
  });
  const settings = bundle?.mixMatchSettings;
  if (!bundle || !settings) return { error: "Bundle not found." };

  if (!settings.displayAsBundleLine) {
    if (settings.parentProductId) {
      await deleteMixMatchParentProduct(admin, settings.parentProductId);
      await db.mixMatchSettings.update({
        where: { bundleId },
        data: { parentProductId: null, parentVariantId: null },
      });
    }
    return {};
  }

  const image = settings.bundleImageUrl || bundle.mixMatchItems[0]?.imageUrl || null;
  const isNew = !settings.parentProductId;

  const buildInput = (productId: string | null, variantId: string | null) => ({
    ...(productId ? { id: productId } : {}),
    title: bundle.name,
    status: "UNLISTED",
    productType: "Bundle",
    tags: ["bundlekit", "bundlekit-mix-match"],
    productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
    variants: [
      {
        ...(variantId ? { id: variantId } : {}),
        optionValues: [{ optionName: "Title", name: "Default Title" }],
        price: Math.max(price, 0).toFixed(2),
        // A presentation-only product: stock is tracked on the bundle's items.
        inventoryItem: { tracked: false },
      },
    ],
    ...((!productId || imageChanged) && image
      ? { files: [{ originalSource: image, contentType: "IMAGE", alt: bundle.name }] }
      : {}),
  });

  let json = await gql(admin, PRODUCT_SET_MUTATION, {
    input: buildInput(settings.parentProductId, settings.parentVariantId),
  });
  let result = json?.data?.productSet;

  // The merchant may have deleted the product in Shopify admin — recreate it.
  if (!isNew && (!result?.product || result.userErrors?.length)) {
    console.warn("[Bundler] Mix & match parent product missing, recreating:", result?.userErrors || json?.errors);
    json = await gql(admin, PRODUCT_SET_MUTATION, { input: buildInput(null, null) });
    result = json?.data?.productSet;
  }

  const productId: string | undefined = result?.product?.id;
  const variantId: string | undefined = result?.product?.variants?.nodes?.[0]?.id;
  if (!productId || !variantId) {
    console.error("[Bundler] Mix & match parent product sync failed:", json?.errors, result?.userErrors);
    return {
      error: result?.userErrors?.[0]?.message || "Couldn't create the bundle product for the cart bundle line.",
    };
  }

  // A cart transform's parent variant must be published.
  if (productId !== settings.parentProductId) {
    try {
      await publishToAllChannels(admin, productId);
    } catch (err) {
      console.error("[Bundler] Mix & match parent product publish failed:", err);
    }
  }

  await db.mixMatchSettings.update({
    where: { bundleId },
    data: { parentProductId: productId, parentVariantId: variantId },
  });
  return {};
}

/** Deletes a parent product. Safe to call with null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deleteMixMatchParentProduct(admin: any, productId: string | null | undefined) {
  if (!productId) return;
  try {
    await gql(
      admin,
      `#graphql
      mutation productDelete($input: ProductDeleteInput!) {
        productDelete(input: $input) { userErrors { field message } }
      }`,
      { input: { id: productId } },
    );
  } catch (err) {
    console.error("[Bundler] Mix & match parent product delete failed:", err);
  }
}
