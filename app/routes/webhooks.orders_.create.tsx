import type { ActionFunctionArgs } from "@remix-run/node";
import { ApiVersion } from "@shopify/shopify-app-remix/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// Titles our automatic app discount has used (current + legacy + casing variants).
// See DISCOUNT_TITLE in app/utils/syncDiscount.server.ts
const BUNDLE_DISCOUNT_TITLES = ["bundler quantity breaks", "quantity breaks", "bundle discount"];

// Cart line properties set by the widgets — see volume-widget.js / classic-bundle.js / mix-match.js
const BUNDLE_ID_PROPERTY = "_bundler_bundle_id";
const BREAK_ID_PROPERTY = "_bundler_break_id";
// Set by mix-match.js — one value per bundle added to the cart.
const MIX_MATCH_GROUP_PROPERTY = "_bundler_mm_group";

/**
 * Mix & match bundles shown as one bundle line are merged by the cart
 * transform. Their order line items are the bundle's components and don't
 * carry the widget's properties — the bundle line's attributes live on the
 * line item group, which only the GraphQL API exposes. Returns
 * line item id → that group's attributes, in the webhook's properties shape.
 */
async function bundleGroupProperties(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  orderId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lineItems: any[],
): Promise<Map<string, { name: string; value: string }[]>> {
  const result = new Map<string, { name: string; value: string }[]>();
  const needsLookup = lineItems.some(
    (li) =>
      li.sales_line_item_group_id != null &&
      !(li.properties ?? []).some((p: any) => p?.name === BUNDLE_ID_PROPERTY),
  );
  if (!admin || !needsLookup) return result;

  try {
    const res = await admin.graphql(
      `#graphql
      query orderLineItemGroups($id: ID!) {
        order(id: $id) {
          lineItems(first: 250) {
            nodes { id lineItemGroup { customAttributes { key value } } }
          }
        }
      }`,
      { variables: { id: `gid://shopify/Order/${orderId}` }, apiVersion: ApiVersion.April26 },
    );
    const json = await res.json();
    for (const node of json?.data?.order?.lineItems?.nodes ?? []) {
      const attrs = node.lineItemGroup?.customAttributes ?? [];
      if (!attrs.length) continue;
      result.set(
        numericIdFromGid(node.id) as string,
        attrs.map((a: { key: string; value: string }) => ({ name: a.key, value: a.value })),
      );
    }
  } catch (err) {
    console.error("[Analytics] orders/create — line item group lookup failed:", err);
  }
  return result;
}

function numericIdFromGid(gid: string | null | undefined): string | null {
  if (!gid) return null;
  const match = String(gid).match(/(\d+)$/);
  return match ? match[1] : String(gid);
}

type LineItemRow = {
  shopifyLineItemId: string;
  productId: string | null;
  variantId: string | null;
  title: string | null;
  sku: string | null;
  quantity: number;
  originalUnitPrice: number;
  discountedUnitPrice: number;
  totalPrice: number;
  discountAmount: number;
  bundleId: string | null;
  breakId: string | null;
  bundleQty: number | null;
  isBundleItem: boolean;
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, admin } = await authenticate.webhook(request);

  try {
    const order = payload as any;
    const shopifyOrderId = String(order.id);

    // Only record analytics when the merchant has opted in to data collection
    const setting = await db.analyticsSetting.findUnique({ where: { shop } });
    if (!setting?.collectOrderData) {
      return new Response("OK", { status: 200 });
    }

    const lineItemsPayload: any[] = order.line_items ?? [];

    // A line item's own properties plus, for merged bundle components, the
    // properties of the bundle line they belong to.
    const groupProps = await bundleGroupProperties(admin, shopifyOrderId, lineItemsPayload);
    const propsOf = (li: any): any[] => [
      ...(li.properties ?? []),
      ...(groupProps.get(String(li.id)) ?? []),
    ];

    // Find our discount applications, so bundle discounts can be told apart from
    // unrelated ones on the order. The discount function labels each discount
    // with the bundle's name, which the merchant can change.
    const shopBundles = await db.bundle.findMany({ where: { shop }, select: { name: true } });
    const bundleDiscountTitles = new Set([
      ...BUNDLE_DISCOUNT_TITLES,
      ...shopBundles.map((b) => b.name.trim().toLowerCase()),
    ]);
    const bundleAppIndexes = new Set<number>();
    (order.discount_applications ?? []).forEach((app: any, index: number) => {
      const title = String(app?.title ?? "").trim().toLowerCase();
      if (app?.type === "automatic" && bundleDiscountTitles.has(title)) bundleAppIndexes.add(index);
    });

    // Candidate bundle IDs tagged via cart line properties (quantity-break + classic widgets)
    const candidateBundleIds = new Set<string>();
    for (const li of lineItemsPayload) {
      const props = propsOf(li);
      const value = props.find((p) => p?.name === BUNDLE_ID_PROPERTY)?.value;
      if (value) candidateBundleIds.add(String(value));
    }

    // Only trust bundle IDs that actually belong to this shop
    const validBundles = candidateBundleIds.size
      ? await db.bundle.findMany({
          where: { id: { in: Array.from(candidateBundleIds) }, shop },
          select: { id: true },
        })
      : [];
    const validBundleIds = new Set(validBundles.map((b) => b.id));

    // Fallback path: standalone bundles are synced as their own Shopify product,
    // so map by product_id when no cart-line property is present.
    const standaloneBundles = await db.standaloneBundleProduct.findMany({
      where: { shop, shopifyProductId: { not: null } },
      select: { shopifyProductId: true, bundleId: true },
    });
    const standaloneByProductId = new Map<string, string>();
    for (const sb of standaloneBundles) {
      const numeric = numericIdFromGid(sb.shopifyProductId);
      if (numeric) standaloneByProductId.set(numeric, sb.bundleId);
    }

    // Mix & match bundle groups per bundleId: one group = one bundle sold.
    const mixMatchGroupsByBundle = new Map<string, Set<string>>();

    const lineItemRows: LineItemRow[] = lineItemsPayload.map((li) => {
      const props = propsOf(li);
      const propBundleId = props.find((p) => p?.name === BUNDLE_ID_PROPERTY)?.value;
      const propBreakId = props.find((p) => p?.name === BREAK_ID_PROPERTY)?.value;
      const propMixMatchGroup = props.find((p) => p?.name === MIX_MATCH_GROUP_PROPERTY)?.value;

      let bundleId: string | null = null;
      let breakId: string | null = null;

      if (propBundleId && validBundleIds.has(String(propBundleId))) {
        bundleId = String(propBundleId);
        breakId = propBreakId ? String(propBreakId) : null;
        if (propMixMatchGroup) {
          const groups = mixMatchGroupsByBundle.get(bundleId) ?? new Set<string>();
          groups.add(String(propMixMatchGroup));
          mixMatchGroupsByBundle.set(bundleId, groups);
        }
      } else if (li.product_id != null) {
        const mapped = standaloneByProductId.get(String(li.product_id));
        if (mapped) bundleId = mapped;
      }

      const quantity = Number(li.quantity ?? 0);
      const unitPrice = parseFloat(li.price ?? "0");
      const totalPrice = unitPrice * quantity;

      let lineDiscount = 0;
      for (const allocation of li.discount_allocations ?? []) {
        if (bundleAppIndexes.has(allocation.discount_application_index)) {
          lineDiscount += parseFloat(allocation.amount ?? "0");
        }
      }

      const discountedUnitPrice = quantity > 0 ? (totalPrice - lineDiscount) / quantity : unitPrice;

      return {
        shopifyLineItemId: String(li.id),
        productId: li.product_id != null ? String(li.product_id) : null,
        variantId: li.variant_id != null ? String(li.variant_id) : null,
        title: li.title ?? null,
        sku: li.sku ?? null,
        quantity,
        originalUnitPrice: unitPrice,
        discountedUnitPrice,
        totalPrice,
        discountAmount: lineDiscount,
        bundleId,
        breakId,
        bundleQty: bundleId ? quantity : null,
        isBundleItem: !!bundleId,
      };
    });

    // Aggregate per (bundleId, breakId) so one order with multiple bundle
    // line items produces clean per-bundle revenue/discount totals.
    const bundleGroups = new Map<
      string,
      { bundleId: string; breakId: string | null; qty: number; revenue: number; discount: number }
    >();
    for (const row of lineItemRows) {
      if (!row.bundleId) continue;
      const key = `${row.bundleId}::${row.breakId ?? ""}`;
      const group = bundleGroups.get(key) ?? {
        bundleId: row.bundleId,
        breakId: row.breakId,
        qty: 0,
        revenue: 0,
        discount: 0,
      };
      group.qty += row.quantity;
      group.revenue += row.totalPrice;
      group.discount += row.discountAmount;
      bundleGroups.set(key, group);
    }

    // Mix & match: bundleQuantity is the number of bundles bought, not the
    // number of items in them.
    for (const group of bundleGroups.values()) {
      const mixMatchGroups = mixMatchGroupsByBundle.get(group.bundleId);
      if (mixMatchGroups) group.qty = mixMatchGroups.size;
    }

    const shippingTotal =
      order.total_shipping_price_set?.shop_money?.amount != null
        ? parseFloat(order.total_shipping_price_set.shop_money.amount)
        : (order.shipping_lines ?? []).reduce(
            (sum: number, sl: any) => sum + parseFloat(sl.price ?? "0"),
            0,
          );

    const orderData = {
      shopDomain: shop,
      shopifyOrderId,
      orderNumber: order.name ?? (order.order_number != null ? String(order.order_number) : null),
      currency: order.currency ?? order.presentment_currency ?? "USD",
      subtotalPrice: parseFloat(order.subtotal_price ?? "0"),
      totalPrice: parseFloat(order.total_price ?? "0"),
      totalDiscount: parseFloat(order.total_discounts ?? "0"),
      totalTax: parseFloat(order.total_tax ?? "0"),
      totalShipping: shippingTotal,
      refundedAmount: 0,
      financialStatus: order.financial_status ?? null,
      fulfillmentStatus: order.fulfillment_status ?? null,
      shopifyCreatedAt: new Date(order.created_at),
      shopifyUpdatedAt: new Date(order.updated_at ?? order.created_at),
      processedAt: order.processed_at ? new Date(order.processed_at) : null,
      cancelledAt: order.cancelled_at ? new Date(order.cancelled_at) : null,
      isTest: !!order.test,
    };

    await db.$transaction(async (tx) => {
      await tx.shop.upsert({
        where: { shopDomain: shop },
        update: {},
        create: { shopDomain: shop },
      });

      // Idempotent against Shopify's at-least-once webhook redelivery.
      const existing = await tx.shopifyOrder.findUnique({
        where: { shopDomain_shopifyOrderId: { shopDomain: shop, shopifyOrderId } },
        select: { id: true },
      });

      let orderRecordId: string;
      if (existing) {
        orderRecordId = existing.id;
        await tx.shopifyOrderLineItem.deleteMany({ where: { orderId: orderRecordId } });
        await tx.bundleOrder.deleteMany({ where: { orderId: orderRecordId } });
        await tx.shopifyOrder.update({ where: { id: orderRecordId }, data: orderData });
      } else {
        const created = await tx.shopifyOrder.create({ data: orderData });
        orderRecordId = created.id;
      }

      if (lineItemRows.length) {
        await tx.shopifyOrderLineItem.createMany({
          data: lineItemRows.map((row) => ({ ...row, orderId: orderRecordId })),
        });
      }

      if (bundleGroups.size) {
        await tx.bundleOrder.createMany({
          data: Array.from(bundleGroups.values()).map((g) => ({
            orderId: orderRecordId,
            bundleId: g.bundleId,
            breakId: g.breakId,
            bundleQuantity: g.qty,
            bundleRevenue: g.revenue,
            bundleDiscount: g.discount,
          })),
        });
      }
    });

    console.log(
      `[Analytics] orders/create — recorded order ${order.name ?? order.id} for ${shop} (lineItems=${lineItemRows.length}, bundles=${bundleGroups.size})`,
    );

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[Analytics] orders/create webhook failed:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};
