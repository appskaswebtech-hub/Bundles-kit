import db from "../db.server";
import { shouldShowBranding } from "../models/bundle.server";
import {
  COLOR_PAGES,
  DEFAULT_WIDGET_COLORS,
  WIDGET_COLOR_FIELDS,
  type WidgetColors,
} from "./widgetColors";

const SELECT = {
  primary_color: true,
  badge_text: true,
  selected_bg: true,
  text_color: true,
  border_color: true,
  original_price_color: true,
} as const;

/**
 * Colors the merchant chose for a bundle type. Null when they never changed
 * them (or reset them): the widget then keeps its own look.
 */
export async function getWidgetColors(shopDomain: string, bundleType: string): Promise<WidgetColors | null> {
  const page = Object.values(COLOR_PAGES).find((p) => p.bundleType === bundleType);
  if (!page) return null;
  const saved = await db.shopSetting.findFirst({
    where: { shop: { shopDomain }, widgetType: page.widgetType },
    select: SELECT,
  });
  if (!saved || WIDGET_COLOR_FIELDS.every((f) => saved[f].toLowerCase() === DEFAULT_WIDGET_COLORS[f])) return null;
  return saved;
}

/** Whether a bundle type's widget shows "Powered by Bundle kit & Quantity Breaks". Only the Advanced plan can remove it. */
export async function showsBranding(shopDomain: string, bundleType: string) {
  const page = Object.values(COLOR_PAGES).find((p) => p.bundleType === bundleType);
  return page ? shouldShowBranding(shopDomain, page.widgetType) : false;
}

/** `brandingRemoved` is left as it was when undefined. */
export async function saveWidgetColors(
  shopDomain: string,
  widgetType: string,
  colors: WidgetColors,
  brandingRemoved?: boolean,
) {
  const shop = await db.shop.upsert({
    where: { shopDomain },
    update: {},
    create: { shopDomain, planName: "free" },
    select: { id: true },
  });
  await db.shopSetting.upsert({
    where: { shopId_widgetType: { shopId: shop.id, widgetType } },
    update: { ...colors, brandingRemoved },
    create: { shopId: shop.id, widgetType, ...colors, brandingRemoved },
  });
}
