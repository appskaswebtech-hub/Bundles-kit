import { json } from "@remix-run/node";
import db from "../db.server";
import { checkAppAccess } from "./checkAccess.server";
import { getShopPlanFromDB } from "./planUtils";

// Bundle types that support the "Bundle shortcode" feature.
export const SHORTCODE_BUNDLE_TYPES = ["QUANTITY_BREAKS", "VOLUME_DISCOUNT"];

// TEMP (testing only): also accept "advanced" from the ShopPlan DB table, so the
// feature can be tested without a real Shopify subscription.
// Set to false (or delete the DB branch below) before release.
const ALLOW_DB_PLAN_FOR_TESTING = true;

/** Shortcode is Advanced-plan only. `activePlan` comes from checkAppAccess() (Shopify billing). */
export async function canUseShortcode(activePlan: string | null, shop: string) {
  if (activePlan === "advanced") return true;
  if (ALLOW_DB_PLAN_FOR_TESTING) {
    const dbPlan = await getShopPlanFromDB(shop);
    return dbPlan?.key === "advanced";
  }
  return false;
}

export const buildShortcode = (bundleId: string) => `[bundlekit id="${bundleId}"]`;

/** Same targeting rule as api.widget-data / the discount function config. */
export function isProductTargeted(
  bundle: { productSelectionType: string; selectedProductIds: string | null },
  productId: string,
) {
  if (bundle.productSelectionType === "ALL_PRODUCTS") return true;
  try {
    const ids = JSON.parse(bundle.selectedProductIds || "[]");
    return ids.includes(productId) || ids.includes(Number(productId));
  } catch {
    return false;
  }
}

/**
 * Handles the "saveShortcode" action intent shared by the Quantity breaks and
 * Volume discount edit pages. Only saves the shortcode fields — never touches
 * the rest of the bundle.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function handleSaveShortcode(args: {
  admin: any;
  billing: any;
  shop: string;
  bundleId: string;
  formData: FormData;
}) {
  const { admin, billing, shop, bundleId, formData } = args;

  // Server-side plan gate — the disabled button in the UI is not enough.
  const { activePlan } = await checkAppAccess(admin, billing);
  if (!(await canUseShortcode(activePlan, shop))) {
    return json(
      { shortcodeSaved: false, error: "Bundle shortcode is available on the Advanced plan." },
      { status: 403 },
    );
  }

  const bundle = await db.bundle.findFirst({
    where: { id: bundleId, shop, bundleType: { in: SHORTCODE_BUNDLE_TYPES } },
    select: { id: true, productSelectionType: true, selectedProductIds: true },
  });
  if (!bundle) {
    return json({ shortcodeSaved: false, error: "Bundle not found." }, { status: 404 });
  }

  const productId = String(formData.get("shortcodeProductId") || "").trim();
  const productHandle = String(formData.get("shortcodeProductHandle") || "").trim();
  const productTitle = String(formData.get("shortcodeProductTitle") || "").trim();

  // Empty productId clears the shortcode product.
  if (productId && (!/^\d+$/.test(productId) || !productHandle)) {
    return json({ shortcodeSaved: false, error: "Invalid product selected." }, { status: 400 });
  }

  // Discount only applies to targeted products — checked against the saved bundle.
  if (productId && !isProductTargeted(bundle, productId)) {
    return json(
      {
        shortcodeSaved: false,
        error:
          "This product isn't in the bundle's selected products. Add it under Product selection and save the bundle first.",
      },
      { status: 400 },
    );
  }

  await db.bundle.update({
    where: { id: bundle.id },
    data: productId
      ? {
          shortcode: buildShortcode(bundle.id),
          shortcodeProductId: productId,
          shortcodeProductHandle: productHandle,
          shortcodeProductTitle: productTitle || null,
        }
      : {
          shortcode: null,
          shortcodeProductId: null,
          shortcodeProductHandle: null,
          shortcodeProductTitle: null,
        },
  });

  return json({ shortcodeSaved: true });
}
