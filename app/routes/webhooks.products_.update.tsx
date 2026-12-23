import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { activationLimitError } from "../utils/planLimit.server";
import { syncStandaloneBundleStatus } from "../utils/syncStandaloneBundleProduct.server";
// products/update webhook
// Quantity-break / classic bundles need no sync: the discount function reads
// live product data at checkout. Mix & match pools store each product's
// handle (the storefront widget loads /products/<handle>.js), so keep the
// handle, title and image in step with the product.
export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const { topic, shop, payload, admin } = await authenticate.webhook(request);
   
    const productId = payload?.id != null ? String(payload.id) : null;
      
    // ─────────────────────────────────────────────────────────────
    // 1. STANDALONE BUNDLE PRODUCT STATUS SYNC
    // ─────────────────────────────────────────────────────────────
    if (productId) {
      const standaloneMatch = await prisma.standaloneBundleProduct.findFirst({
        where: {
          shop,
          shopifyProductId: { contains: productId },
        },
        select: { bundleId: true },
      });
      if (standaloneMatch) {
        const rawStatus = (payload?.status || "").toLowerCase();
        // Shopify has no "PAUSED": a draft product means the bundle is paused.
        const newStatus = rawStatus === "draft" ? "PAUSED" : "ACTIVE";
        if (newStatus === "ACTIVE" && (await activationLimitError(shop, [standaloneMatch.bundleId]))) {
          // Over the plan limit: keep the bundle off and unpublish its product again.
          if (admin) await syncStandaloneBundleStatus(admin, shop, [standaloneMatch.bundleId]);
          return new Response("OK", { status: 200 });
        }
        await prisma.bundle.update({
          where: { id: standaloneMatch.bundleId },
          data: {
            status: newStatus,
          },
        });
       
        if (payload?.handle) {
          await prisma.standaloneBundleProduct.update({
            where: { bundleId: standaloneMatch.bundleId },
            data: { shopifyHandle: payload.handle },
          });
        }
        console.log(`[Webhook] ✅ Standalone bundle ${standaloneMatch.bundleId} status updated to ${newStatus}`);
        return new Response("OK", { status: 200 });
      }
    }
    // ─────────────────────────────────────────────────────────────
    // 2. MIX & MATCH POOL SYNC (Aapka existing code)
    // ─────────────────────────────────────────────────────────────
    if (productId && payload?.handle) {
      const updated = await prisma.mixMatchItem.updateMany({
        where: { shop, productId },
        data: {
          productHandle: payload.handle,
          title: payload.title ?? undefined,
          imageUrl: payload.image?.src ?? payload.images?.[0]?.src ?? undefined,
        },
      });
      if (updated.count) {
        console.log(`[Webhook] ${topic} — refreshed product ${productId} in ${updated.count} mix & match bundle(s)`);
        return new Response("OK", { status: 200 });
      }
    }
    if (productId && payload?.handle) {
      const updated = await prisma.mixMatchItem.updateMany({
        where: { shop, productId },
        data: {
          productHandle: payload.handle,
          title: payload.title ?? undefined,
          imageUrl: payload.image?.src ?? payload.images?.[0]?.src ?? undefined,
        },
      });
      if (updated.count) {
        console.log(`[Webhook] ${topic} — refreshed product ${productId} in ${updated.count} mix & match bundle(s)`);
        return new Response("OK", { status: 200 });
      }
    }
    console.log(`[Webhook] ${topic} for shop ${shop} — product ${productId} updated (no action needed)`);
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[Webhook] products/update error:", error);
    return new Response("OK", { status: 200 });
  }
};
