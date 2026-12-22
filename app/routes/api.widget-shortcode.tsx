import type { LoaderFunctionArgs } from "@remix-run/node";
import db from "../db.server";
import { getShopColors } from "../models/bundle.server";
import { verifyProxySignature } from "../utils/verifyProxy.server";
import { getShopPlanFromDB } from "../utils/planUtils";
import { SHORTCODE_BUNDLE_TYPES, isProductTargeted } from "../utils/shortcode.server";
import { MIX_MATCH_TYPES, mixMatchInclude, serializeMixMatch } from "../utils/mixMatch.server";

// Storefront endpoint for [bundlekit id="..."] shortcodes.
// Called via the app proxy: /apps/bundler/api/widget-shortcode?bundleId=...
// Kept separate from api.widget-data so product-page widgets are unaffected.

// Colors are stored per widget type (see ShopSetting.widgetType).
const WIDGET_TYPE_BY_BUNDLE_TYPE: Record<string, string> = {
  QUANTITY_BREAKS: "bundler-widget",
  VOLUME_DISCOUNT: "volume-widget",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (process.env.NODE_ENV === "production") {
    if (!verifyProxySignature(url.searchParams)) {
      return respond({ error: "Invalid signature" }, 401);
    }
  }

  // `shop` is added (and signed) by the app proxy.
  const shop = url.searchParams.get("shop");
  const bundleId = url.searchParams.get("bundleId");
  if (!shop || !bundleId) {
    return respond({ error: "Missing shop or bundleId parameter" }, 400);
  }

  // Shortcode is an Advanced-plan feature. The storefront has no billing
  // session, so use the ShopPlan table (kept in sync by billing-return + webhooks).
  const plan = await getShopPlanFromDB(shop);
  if (plan?.key !== "advanced") {
    return respond({ bundle: null, reason: "plan" });
  }

  // Mix & match: the shortcode renders the whole product pool, so no
  // shortcode product is needed.
  const mixMatchBundle = await db.bundle.findFirst({
    where: { id: bundleId, shop, bundleType: { in: MIX_MATCH_TYPES }, status: "ACTIVE", showWidget: true },
    include: mixMatchInclude,
  });
  if (mixMatchBundle) {
    const mixMatch = serializeMixMatch(mixMatchBundle);
    if (!mixMatch || mixMatch.items.length === 0) {
      return respond({ bundle: null, reason: "not_found" });
    }
    const widgetType = "mix-match";
    return respond({
      colors: await getShopColors(shop, widgetType),
      widgetType,
      product: null,
      bundle: {
        id: mixMatchBundle.id,
        name: mixMatchBundle.name,
        title: mixMatchBundle.title,
        bundleType: mixMatchBundle.bundleType,
        mixMatch,
      },
    });
  }

  const bundle = await db.bundle.findFirst({
    where: {
      id: bundleId,
      shop,
      bundleType: { in: SHORTCODE_BUNDLE_TYPES },
      status: "ACTIVE",
      showWidget: true,
    },
    include: { quantityBreaks: { orderBy: { sortOrder: "asc" } } },
  });

  if (!bundle || !bundle.shortcodeProductId || !bundle.shortcodeProductHandle) {
    return respond({ bundle: null, reason: "not_found" });
  }

  // The discount function only discounts targeted products — don't show a
  // discount the checkout won't honour.
  if (!isProductTargeted(bundle, bundle.shortcodeProductId)) {
    return respond({ bundle: null, reason: "product_not_targeted" });
  }

  const widgetType = WIDGET_TYPE_BY_BUNDLE_TYPE[bundle.bundleType];
  const colors = await getShopColors(shop, widgetType);

  return respond({
    colors,
    widgetType,
    product: {
      id: bundle.shortcodeProductId,
      handle: bundle.shortcodeProductHandle,
      title: bundle.shortcodeProductTitle,
    },
    // Same shape as api.widget-data bundles, so the widget renderers can be reused.
    bundle: {
      id: bundle.id,
      name: bundle.name,
      title: bundle.title,
      bundleType: bundle.bundleType,
      quantityBreaks: bundle.quantityBreaks.map((qb) => ({
        id: qb.id,
        type: qb.type,
        quantity: qb.quantity,
        maxQuantity: qb.maxQuantity,
        discountType: qb.discountType,
        discountValue: qb.discountValue,
        savingsText: qb.savingsText,
        description: qb.description,
        freeShipping: qb.freeShipping,
      })),
    },
  });
};
