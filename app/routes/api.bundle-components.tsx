import type { LoaderFunctionArgs } from "@remix-run/node";
import db from "../db.server";
import { verifyProxySignature } from "../utils/verifyProxy.server";

// Serves a standalone bundle's component list (title/image/quantity) to the
// "Bundle Contents" theme app block, keyed by the bundle's own synced
// Shopify product ID — the data comes straight from our DB, no theme/Liquid
// bundle objects involved, so this works identically on every theme.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (process.env.NODE_ENV === "production" && !verifyProxySignature(url.searchParams)) {
    return new Response(JSON.stringify({ error: "Invalid signature" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const shop = url.searchParams.get("shop");
  const productId = url.searchParams.get("productId");

  if (!shop || !productId) {
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    });
  }

  const gid = `gid://shopify/Product/${productId}`;

  const bundleProduct = await db.standaloneBundleProduct.findFirst({
    where: { shop, shopifyProductId: gid },
    include: {
      bundle: {
        include: {
          standaloneBundleItems: { orderBy: { sortOrder: "asc" } },
        },
      },
    },
  });

  const items =
    bundleProduct?.bundle?.standaloneBundleItems.map((item) => ({
      title: item.title || "Product",
      image: item.imageUrl || null,
      quantity: item.defaultQuantity,
    })) ?? [];

  return new Response(
    JSON.stringify({ items, heading: bundleProduct?.bundle?.title || null }),
    {
      status: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    },
  );
};
