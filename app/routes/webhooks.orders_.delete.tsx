import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  try {
    const shopifyOrderId = String((payload as any).id);

    // Cascades to ShopifyOrderLineItem and BundleOrder via onDelete: Cascade
    const deleted = await db.shopifyOrder.deleteMany({
      where: { shopDomain: shop, shopifyOrderId },
    });

    console.log(
      `[Analytics] orders/delete — removed order ${shopifyOrderId} for ${shop} (rows=${deleted.count})`,
    );

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[Analytics] orders/delete webhook failed:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};
