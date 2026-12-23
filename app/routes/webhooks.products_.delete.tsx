import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { bundleDeleteError } from "../utils/bundleDelete.server";

// products/delete webhook
// When a product is deleted in Shopify, remove its ID from any bundle's
// selectedProductIds so stale product references are cleaned up.

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const { topic, shop, payload } = await authenticate.webhook(request);

    console.log(`[Webhook] ${topic} for shop ${shop} — product ${payload?.id} deleted`);

    const deletedProductId = String(payload?.id);
    if (!deletedProductId) {
      return new Response("OK", { status: 200 });
    }

    // Find all bundles for this shop that have specific product selection
    const bundles = await prisma.bundle.findMany({
      where: {
        shop,
        productSelectionType: "SPECIFIC_PRODUCTS",
        selectedProductIds:   { not: null },
      },
      select: { id: true, selectedProductIds: true },
    });

    for (const bundle of bundles) {
      try {
        const ids: string[] = JSON.parse(bundle.selectedProductIds ?? "[]");
        if (!ids.includes(deletedProductId)) continue;

        // Remove the deleted product ID from the list
        const updatedIds = ids.filter((id) => id !== deletedProductId);

        await prisma.bundle.update({
          where: { id: bundle.id },
          data:  { selectedProductIds: JSON.stringify(updatedIds) },
        });

        console.log(`[Webhook] ✅ Removed product ${deletedProductId} from bundle ${bundle.id}`);
      } catch (err) {
        console.error(`[Webhook] Failed to update bundle ${bundle.id}:`, err);
      }
    }

    // Drop the product from every mix & match pool.
    const removed = await prisma.mixMatchItem.deleteMany({
      where: { shop, productId: deletedProductId },
    });
    if (removed.count) {
      console.log(`[Webhook] ✅ Removed product ${deletedProductId} from ${removed.count} mix & match bundle(s)`);
    }

    // A mix & match bundle's cart bundle-line parent product was deleted in
    // Shopify admin: forget it so the next bundle save creates a new one.
    await prisma.mixMatchSettings.updateMany({
      where: { shop, parentProductId: `gid://shopify/Product/${deletedProductId}` },
      data: { parentProductId: null, parentVariantId: null },
    });

    // If the deleted product is a standalone bundle's own synced product
    // (deleted directly in Shopify Admin rather than from the app), remove
    // the bundle on our side too so the two stay in sync both ways.
    const standaloneMatch = await prisma.standaloneBundleProduct.findFirst({
      where: { shop, shopifyProductId: { contains: deletedProductId } },
      select: { bundleId: true },
    });
    if (standaloneMatch && (await bundleDeleteError(standaloneMatch.bundleId))) {
      // It has saved orders, so the row has to stay: just take it offline.
      await prisma.bundle.update({
        where: { id: standaloneMatch.bundleId },
        data: { status: "PAUSED" },
      });
      console.log(`[Webhook] Paused standalone bundle ${standaloneMatch.bundleId} (product deleted, but it has orders)`);
    } else if (standaloneMatch) {
      await prisma.bundle.delete({ where: { id: standaloneMatch.bundleId } });
      console.log(`[Webhook] ✅ Deleted standalone bundle ${standaloneMatch.bundleId} (its product ${deletedProductId} was deleted in Shopify)`);
    }

    console.log(`[Webhook] products/delete complete for shop ${shop}`);
    return new Response("OK", { status: 200 });

  } catch (error) {
    console.error("[Webhook] products/delete error:", error instanceof Error ? error.message : error);
    return new Response("OK", { status: 200 });
  }
};

