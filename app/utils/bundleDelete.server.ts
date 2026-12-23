import db from "../db.server";

/**
 * Error message if the bundle can't be deleted because saved orders still point
 * to it, otherwise null. The database refuses to delete such a bundle.
 */
export async function bundleDeleteError(bundleId: string): Promise<string | null> {
  const orders = await db.shopifyOrder.findMany({
    where: {
      OR: [{ bundleOrders: { some: { bundleId } } }, { lineItems: { some: { bundleId } } }],
    },
    select: { orderNumber: true, shopifyOrderId: true },
    orderBy: { shopifyCreatedAt: "desc" },
    take: 4,
  });
  if (orders.length === 0) return null;

  const names = orders.slice(0, 3).map((o) => o.orderNumber || o.shopifyOrderId).join(", ");
  const more = orders.length > 3 ? " and more" : "";
  return `This bundle can't be deleted because it has orders (${names}${more}). Set its status to Paused instead.`;
}
