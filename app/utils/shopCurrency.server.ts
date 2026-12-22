import db from "../db.server";
import type { ShopCurrency } from "./currency";

// Loads the shop's currency + money format from Shopify. If the Admin API
// call fails, falls back to the currency of the shop's most recent stored
// order instead of silently assuming USD.
export async function getShopCurrency(
  admin: { graphql: (query: string) => Promise<Response> },
  shop: string,
): Promise<ShopCurrency> {
  try {
    const response = await admin.graphql(
      `{ shop { currencyCode currencyFormats { moneyFormat } } }`,
    );
    const body = await response.json();
    const currencyCode = body?.data?.shop?.currencyCode;
    if (currencyCode) {
      return {
        currencyCode,
        moneyFormat: body?.data?.shop?.currencyFormats?.moneyFormat ?? null,
      };
    }
    console.error("[Currency] Shop currency missing in response:", body?.errors);
  } catch (err) {
    console.error("[Currency] Failed to load shop currency:", err);
  }

  const lastOrder = await db.shopifyOrder.findFirst({
    where: { shopDomain: shop, currency: { not: null } },
    orderBy: { shopifyCreatedAt: "desc" },
    select: { currency: true },
  });
  return { currencyCode: lastOrder?.currency ?? "USD", moneyFormat: null };
}
