import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import db from "../db.server";
import { getShopColors, shouldShowBranding } from "../models/bundle.server"; // ✅ Import add kiya
import { verifyProxySignature } from "../utils/verifyProxy.server";
import { getWidgetColors, showsBranding } from "../utils/widgetColors.server";
import type { WidgetColors } from "../utils/widgetColors";
import { isMixMatchType, mixMatchInclude, serializeMixMatch } from "../utils/mixMatch.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  // ✅ Pehle signature verify karo
  if (process.env.NODE_ENV === "production") {
    if (!verifyProxySignature(url.searchParams)) {
      return json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  // ✅ Pehle shop define karo
  const shop = url.searchParams.get("shop");
  const productId = url.searchParams.get("productId");
  const widgetType = url.searchParams.get("widgetType") || " ";
  if (!shop) {
    return json({ error: "Missing shop parameter" }, { status: 400 });
  }

  // ✅ Ab getShopColors call karo — shop define hone ke baad
  const shopColors = await getShopColors(shop, widgetType);

  const bundles = await db.bundle.findMany({
    where: {
      shop,
      status: "ACTIVE",
      showWidget: true,
    },
    include: {
      quantityBreaks: { orderBy: { sortOrder: "asc" } },
      classicBundleSettings: true,
      classicBundleItems: { orderBy: { sortOrder: "asc" } },
      ...mixMatchInclude,
    },
    // Same priority: the newest bundle is shown.
    orderBy: [{ prioritySequence: "asc" }, { createdAt: "desc" }],
  });

  const matchingBundles = bundles.filter((bundle) => {
    // Classic bundles show up on the product pages of their own component
    // products, not via the generic productSelectionType targeting rules.
    if (bundle.bundleType === "CLASSIC_BUNDLE") {
      if (!productId) return false;
      return bundle.classicBundleItems.some(
        (item) => item.productId === productId || item.productId === String(productId),
      );
    }

    // Mix & match bundles show up on the product pages of the products in their pool.
    if (isMixMatchType(bundle.bundleType)) {
      if (!productId) return false;
      return bundle.mixMatchItems.some((item) => item.productId === String(productId));
    }

    if (bundle.productSelectionType === "ALL_PRODUCTS") return true;
    if (!productId) return false;
    try {
      const ids = JSON.parse(bundle.selectedProductIds || "[]");
      return (
        ids.includes(productId) ||
        ids.includes(Number(productId)) ||
        ids.includes(String(productId))
      );
    } catch {
      return false;
    }
  });

  // Classic and mix & match colors and branding from Settings, by bundle type.
  const bundleColors: Record<string, WidgetColors | null> = {};
  const bundleBranding: Record<string, boolean> = {};
  for (const type of new Set(matchingBundles.map((b) => String(b.bundleType)))) {
    bundleColors[type] = await getWidgetColors(shop, type);
    bundleBranding[type] = await showsBranding(shop, type);
  }

  // ✅ Colors top level pe, bundle ke andar nahi
  const payload = {
    colors: shopColors,
    showBranding: await shouldShowBranding(shop, widgetType),
    bundles: matchingBundles.map((b) => ({
      id: b.id,
      name: b.name,
      title: b.title,
      bundleType: b.bundleType,
      customColors: bundleColors[b.bundleType] ?? null,
      showBranding: bundleBranding[b.bundleType] ?? false,
      quantityBreaks: b.quantityBreaks.map((qb) => ({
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
      classicBundle: b.classicBundleSettings
        ? {
            description: b.classicBundleSettings.description,
            totalPriceTemplate: b.classicBundleSettings.totalPriceTemplate,
            ctaButtonText: b.classicBundleSettings.ctaButtonText,
            textUnderCta: b.classicBundleSettings.textUnderCta,
            discountType: b.classicBundleSettings.discountType,
            discountValue: b.classicBundleSettings.discountValue,
            items: b.classicBundleItems.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              title: item.title,
              image: item.imageUrl,
              price: item.price,
              quantity: item.quantity,
            })),
          }
        : null,
      mixMatch: isMixMatchType(b.bundleType) ? serializeMixMatch(b) : null,
    })),
  };

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
};