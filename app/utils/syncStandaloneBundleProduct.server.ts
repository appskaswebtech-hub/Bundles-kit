import db from "../db.server";
import { calcBundleTotal } from "./bundlePricing";

type SyncResult = { productId: string; variantId: string; handle: string | null; finalPrice: number };
type SyncError = { error: string };

/**
 * Products created via the Admin API aren't published to any sales channel
 * by default — without this, the storefront renders the product page but
 * the buy button shows "Unavailable". Publishes to every channel the shop
 * already has products published to (mirrors what a normal product gets
 * when created through the Shopify Admin UI).
 */
export async function publishToAllChannels(admin: any, productId: string) {
  const publicationsResponse = await admin.graphql(
    `#graphql
    query getPublications {
      publications(first: 25) {
        nodes { id name }
      }
    }`,
  );
  const publicationsJson = await publicationsResponse.json();
  if (publicationsJson?.errors) {
    console.error("[Bundler] Standalone bundle publications query errors:", publicationsJson.errors);
    return;
  }
  const publications = publicationsJson?.data?.publications?.nodes || [];
  if (publications.length === 0) return;

  const publishResponse = await admin.graphql(
    `#graphql
    mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) {
        userErrors { field message }
      }
    }`,
    {
      variables: {
        id: productId,
        input: publications.map((p: any) => ({ publicationId: p.id })),
      },
    },
  );
  const publishJson = await publishResponse.json();
  const errors = publishJson?.data?.publishablePublish?.userErrors;
  if (publishJson?.errors || errors?.length) {
    console.error("[Bundler] Standalone bundle channel publish errors:", publishJson?.errors, errors);
  }
}

/**
 * Polls a productBundleCreate/productBundleUpdate operation until Shopify
 * finishes building the bundle. There is no "FAILED" status in this API —
 * failure shows up as userErrors on an otherwise CREATED/ACTIVE operation,
 * so that's checked on every poll rather than waiting for a terminal state.
 */
async function pollBundleOperation(admin: any, operationId: string): Promise<{ productId: string; variantId: string; handle: string | null }> {
  const MAX_ATTEMPTS = 20;
  const DELAY_MS = 800;

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await new Promise((r) => setTimeout(r, DELAY_MS));

    const res = await admin.graphql(
      `#graphql
      query PollBundleOperation($id: ID!) {
        productOperation(id: $id) {
          status
          ... on ProductBundleOperation {
            id
            product {
              id
              handle
              variants(first: 1) { nodes { id } }
            }
            userErrors { field message }
          }
        }
      }`,
      { variables: { id: operationId } },
    );

    const data = await res.json();
    if (data?.errors) {
      throw new Error(`productOperation query errors: ${JSON.stringify(data.errors)}`);
    }
    const op = data.data?.productOperation;

    if (op?.userErrors?.length > 0) {
      throw new Error(`Bundle operation failed: ${JSON.stringify(op.userErrors)}`);
    }

    if (op?.status === "COMPLETE") {
      const productId = op.product?.id;
      const variantId = op.product?.variants?.nodes?.[0]?.id;
      if (!productId || !variantId) {
        throw new Error("Bundle operation COMPLETE but product/variant ID missing in response");
      }
      return { productId, variantId, handle: op.product?.handle ?? null };
    }
  }

  throw new Error(`Bundle operation timed out after ${(MAX_ATTEMPTS * DELAY_MS) / 1000}s`);
}

type BundleVariant = { id: string; components: Array<{ price: number; quantity: number }> };

/**
 * Fetches every variant of the bundle product together with the exact
 * component variants (and quantities) Shopify mapped it to — each option
 * combination the customer can pick is its own bundle variant, so each one
 * needs its own price computed from its own components.
 */
async function fetchBundleVariants(admin: any, productId: string): Promise<BundleVariant[]> {
  const result: BundleVariant[] = [];
  let after: string | null = null;

  do {
    const res: any = await admin.graphql(
      `#graphql
      query BundleVariants($id: ID!, $after: String) {
        product(id: $id) {
          variants(first: 100, after: $after) {
            nodes {
              id
              productVariantComponents(first: 10) {
                nodes { quantity productVariant { price } }
              }
            }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { variables: { id: productId, after } },
    );
    const json: any = await res.json();
    if (json?.errors) {
      throw new Error(`Bundle variants query errors: ${JSON.stringify(json.errors)}`);
    }
    const variants: any = json?.data?.product?.variants;
    (variants?.nodes || []).forEach((v: any) => {
      result.push({
        id: v.id,
        components: (v.productVariantComponents?.nodes || []).map((c: any) => ({
          price: parseFloat(c.productVariant?.price || "0"),
          quantity: c.quantity || 0,
        })),
      });
    });
    after = variants?.pageInfo?.hasNextPage ? variants.pageInfo.endCursor : null;
  } while (after);

  return result;
}

/**
 * Which of these products are bundles themselves. Shopify doesn't allow a bundle
 * inside another bundle. If the lookup fails nothing is reported here, and
 * Shopify still refuses the bundle when it is synced.
 */
export async function findBundleProducts(admin: any, productIds: string[]): Promise<string[]> {
  try {
    const response = await admin.graphql(
      `#graphql
      query findBundleProducts($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            variants(first: 1) {
              nodes { productVariantComponents(first: 1) { nodes { id } } }
            }
          }
        }
      }`,
      { variables: { ids: productIds.map((id) => `gid://shopify/Product/${id}`) } },
    );
    const { data } = await response.json();
    return (data?.nodes ?? [])
      .filter((p: any) => p?.variants?.nodes?.[0]?.productVariantComponents?.nodes?.length > 0)
      .map((p: any) => p.id.split("/").pop());
  } catch (err) {
    console.error("[Bundler] Bundle product lookup failed:", err);
    return [];
  }
}

/** Shopify's own reasons, so the merchant sees what to fix. */
const rejectedMessage = (userErrors: { message: string }[] | undefined) => {
  const reasons = (userErrors ?? []).map((e) => e.message).join(" ");
  return reasons
    ? `Shopify couldn't create the bundle product: ${reasons}`
    : "Shopify couldn't create the bundle product. Please try saving again.";
};

/**
 * Creates (or updates) the real Shopify **bundle product** that represents a
 * standalone bundle, using Shopify's native productBundleCreate/Update —
 * this is what makes checkout deduct each component's own inventory and
 * show the bundle's contents, instead of just being a flat priced product.
 */
export async function syncStandaloneBundleProduct(
  admin: any,
  shop: string,
  bundleId: string,
): Promise<SyncResult | SyncError | null> {
  const bundle = await db.bundle.findFirst({
    where: { id: bundleId, shop, bundleType: "STANDALONE_BUNDLE" },
    include: {
      standaloneBundleProduct: true,
      standaloneBundleItems: true,
    },
  });

  if (!bundle || !bundle.standaloneBundleProduct) return null;
  if (bundle.standaloneBundleItems.length === 0) return null;

  const items = bundle.standaloneBundleItems;

  // Fetch each component's options and every one of its variants — when a
  // component has real options (Size, Color, ...), the customer picks the
  // variant themselves on the bundle's storefront page, same as they would
  // on that product's own page, so every variant needs to be considered
  // (not just whichever one was selected while building the bundle).
  const productGids = items.map((i) => `gid://shopify/Product/${i.productId}`);

  const componentsResponse = await admin.graphql(
    `#graphql
    query getComponents($productIds: [ID!]!) {
      products: nodes(ids: $productIds) {
        ... on Product {
          id
          options { id name optionValues { name } }
          variants(first: 100) {
            nodes { id price inventoryItem { tracked } }
          }
        }
      }
    }`,
    { variables: { productIds: productGids } },
  );
  const componentsJson = await componentsResponse.json();
  if (componentsJson?.errors) {
    console.error("[Bundler] Standalone bundle component lookup errors:", componentsJson.errors);
    return { error: "Couldn't look up the selected products in Shopify. Please try saving again." };
  }

  const productsById: Record<string, any> = {};
  (componentsJson.data?.products || []).filter(Boolean).forEach((p: any) => {
    productsById[p.id.split("/").pop()] = p;
  });

  // Every variant a customer could possibly pick for a component needs
  // inventory tracking on — not just the one used for the price snapshot.
  const untracked = items.filter((i) => {
    const variants = productsById[i.productId]?.variants?.nodes || [];
    return variants.some((v: any) => v.inventoryItem?.tracked === false);
  });
  if (untracked.length > 0) {
    const names = untracked.map((i) => i.title || i.productId).join(", ");
    return {
      error: `These bundle products need inventory tracking turned on for every variant before they can be used in a bundle: ${names}.`,
    };
  }

  const priceById: Record<string, number> = {};
  items.forEach((i) => {
    const variants = productsById[i.productId]?.variants?.nodes || [];
    const representative = variants.find((v: any) => v.id === `gid://shopify/ProductVariant/${i.variantId}`) || variants[0];
    priceById[i.productId] = representative ? parseFloat(representative.price || "0") : 0;
  });

  const { final: finalPrice } = calcBundleTotal(
    items.map((i) => ({ price: priceById[i.productId] || 0, defaultQuantity: i.defaultQuantity })),
    bundle.standaloneBundleProduct.discountType,
    bundle.standaloneBundleProduct.discountValue,
  );

  // These option/quantity names become options on the bundle product
  // itself — every component's contributes get merged into one option
  // list, so identical names across components (e.g. two components both
  // hardcoded to "Quantity", or two products that both have a "Size"
  // option) collide and Shopify rejects the whole option set with "Failed
  // to replace options because one or more of the new records could not
  // be saved." Prefixing with the component's own title once there's more
  // than one component guarantees every name is unique.
  const disambiguate = (item: (typeof items)[number], label: string) =>
    items.length > 1 ? `${item.title || "Item"}: ${label}` : label;

  const components = items.map((item) => {
    const product = productsById[item.productId];

    // Offer every value for each of the component's options, so the
    // customer picks the variant themselves at bundle purchase time.
    // Shopify's Bundle API requires every one of the component product's
    // options to be mapped — including the synthetic "Title"/"Default
    // Title" option on single-variant products — otherwise it rejects the
    // whole mutation with "Missing or invalid options found for
    // components targeting product_ids [...]".
    const optionSelections = (product?.options || []).map((opt: any) => ({
      componentOptionId: opt.id,
      name: disambiguate(item, opt.name),
      values: (opt.optionValues || []).map((v: any) => v.name),
    }));

    const component: any = {
      productId: `gid://shopify/Product/${item.productId}`,
      quantity: item.defaultQuantity,
      optionSelections,
    };

    // Customer-adjustable quantity: only when the merchant configured a
    // real range beyond the default fixed quantity.
    if (item.maxQuantity && item.maxQuantity > (item.minQuantity || 1)) {
      const min = Math.max(1, item.minQuantity || 1);
      const values: string[] = [];
      for (let q = min; q <= item.maxQuantity; q++) values.push(String(q));
      component.quantityOption = { name: disambiguate(item, "Quantity"), values };
    }

    return component;
  });

  const status = bundle.status === "ACTIVE" ? "ACTIVE" : "DRAFT";
  const descriptionHtml = bundle.standaloneBundleProduct.description || "";
  let productId = bundle.standaloneBundleProduct.shopifyProductId;
  let variantId = bundle.standaloneBundleProduct.shopifyVariantId;
  let handle = bundle.standaloneBundleProduct.shopifyHandle;

  try {
    if (!productId) {
      const createResponse = await admin.graphql(
        `#graphql
        mutation ProductBundleCreate($input: ProductBundleCreateInput!) {
          productBundleCreate(input: $input) {
            productBundleOperation { id status userErrors { field message } }
            userErrors { field message }
          }
        }`,
        { variables: { input: { title: bundle.title, components } } },
      );
      const createJson = await createResponse.json();
      const createErrors = createJson?.data?.productBundleCreate?.userErrors;
      if (createJson?.errors || createErrors?.length) {
        console.error("[Bundler] productBundleCreate errors:", createJson?.errors, createErrors);
        return { error: rejectedMessage(createErrors) };
      }
      const operationId = createJson?.data?.productBundleCreate?.productBundleOperation?.id;
      if (!operationId) {
        return { error: "Shopify didn't start the bundle creation. Please try saving again." };
      }
      const polled = await pollBundleOperation(admin, operationId);
      productId = polled.productId;
      variantId = polled.variantId;
      handle = polled.handle;
    } else {
      const updateResponse = await admin.graphql(
        `#graphql
        mutation ProductBundleUpdate($input: ProductBundleUpdateInput!) {
          productBundleUpdate(input: $input) {
            productBundleOperation { id status userErrors { field message } }
            userErrors { field message }
          }
        }`,
        { variables: { input: { productId, title: bundle.title, components } } },
      );
      const updateJson = await updateResponse.json();
      const updateErrors = updateJson?.data?.productBundleUpdate?.userErrors;
      if (updateJson?.errors || updateErrors?.length) {
        console.error("[Bundler] productBundleUpdate errors:", updateJson?.errors, updateErrors);
        return { error: rejectedMessage(updateErrors) };
      }
      const operationId = updateJson?.data?.productBundleUpdate?.productBundleOperation?.id;
      if (!operationId) {
        return { error: "Shopify didn't start the bundle update. Please try saving again." };
      }
      const polled = await pollBundleOperation(admin, operationId);
      variantId = polled.variantId;
      handle = polled.handle ?? handle;
    }
  } catch (err: any) {
    console.error("[Bundler] Standalone bundle sync failed:", err);
    return { error: err?.message || "Syncing the bundle to Shopify failed. Please try saving again." };
  }

  // From here on the bundle product itself already exists in Shopify, so a
  // failure in any one of these secondary steps (price, description/status,
  // image, channel publish) shouldn't blow up the whole sync with a generic
  // "failed" message — each is independently try/caught and logged, so a
  // hiccup in one still lets the rest complete and the real productId gets
  // saved either way.

  // Bundle-level fields productBundleCreate/Update don't cover.
  try {
    const detailsResponse = await admin.graphql(
      `#graphql
      mutation productUpdate($product: ProductUpdateInput!) {
        productUpdate(product: $product) {
          userErrors { field message }
        }
      }`,
      { variables: { product: { id: productId, descriptionHtml, status } } },
    );
    const detailsJson = await detailsResponse.json();
    const detailsErrors = detailsJson?.data?.productUpdate?.userErrors;
    if (detailsJson?.errors || detailsErrors?.length) {
      console.error("[Bundler] Standalone bundle details update errors:", detailsJson?.errors, detailsErrors);
    }
  } catch (err) {
    console.error("[Bundler] Standalone bundle details update failed:", err);
  }

  // Price every bundle variant from its own components — not just the first
  // one — so whichever combination the customer picks shows (and charges)
  // its correct discounted price. Falls back to the representative
  // finalPrice for the first variant if the variant lookup fails, which is
  // exactly the previous behaviour.
  let variantUpdates: Array<{ id: string; price: string; compareAtPrice: string | null; inventoryPolicy: string }> = [];
  try {
    const bundleVariants = await fetchBundleVariants(admin, productId);
    variantUpdates = bundleVariants.map((v) => {
      const { subtotal, final } = v.components.length
        ? calcBundleTotal(
            v.components.map((c) => ({ price: c.price, defaultQuantity: c.quantity })),
            bundle.standaloneBundleProduct!.discountType,
            bundle.standaloneBundleProduct!.discountValue,
          )
        : { subtotal: finalPrice, final: finalPrice };
      const price = final.toFixed(2);
      return {
        id: v.id,
        price,
        // Strike-through only when the bundle is actually cheaper — a
        // FIXED_PRICE bundle can cost more than its parts.
        compareAtPrice: subtotal - final >= 0.01 ? subtotal.toFixed(2) : null,
        // CONTINUE so the bundle itself doesn't show sold-out based on its
        // own (untracked) inventory — availability comes from components.
        inventoryPolicy: "CONTINUE",
      };
    });
  } catch (err) {
    console.error("[Bundler] Standalone bundle variants lookup failed:", err);
  }
  if (variantUpdates.length === 0 && variantId) {
    variantUpdates = [{ id: variantId, price: finalPrice.toFixed(2), compareAtPrice: null, inventoryPolicy: "CONTINUE" }];
  }

  const BATCH_SIZE = 100;
  for (let i = 0; i < variantUpdates.length; i += BATCH_SIZE) {
    try {
      const variantResponse = await admin.graphql(
        `#graphql
        mutation productVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            userErrors { field message }
          }
        }`,
        { variables: { productId, variants: variantUpdates.slice(i, i + BATCH_SIZE) } },
      );
      const variantJson = await variantResponse.json();
      const variantErrors = variantJson?.data?.productVariantsBulkUpdate?.userErrors;
      if (variantJson?.errors || variantErrors?.length) {
        console.error("[Bundler] Standalone bundle price update errors:", variantJson?.errors, variantErrors);
      }
    } catch (err) {
      console.error("[Bundler] Standalone bundle price update failed:", err);
    }
  }

  const featuredImageUrl = bundle.standaloneBundleProduct.featuredImageUrl;
  if (featuredImageUrl && productId) {
    try {
      await admin.graphql(
        `#graphql
        mutation productCreateMedia($productId: ID!, $media: [CreateMediaInput!]!) {
          productCreateMedia(productId: $productId, media: $media) {
            mediaUserErrors { field message }
          }
        }`,
        { variables: { productId, media: [{ originalSource: featuredImageUrl, mediaContentType: "IMAGE" }] } },
      );
    } catch (err) {
      console.error("[Bundler] Standalone bundle media sync failed:", err);
    }
  }

  try {
    await publishToAllChannels(admin, productId);
  } catch (err) {
    console.error("[Bundler] Standalone bundle publish failed:", err);
  }

  await db.standaloneBundleProduct.update({
    where: { bundleId },
    data: { shopifyProductId: productId, shopifyVariantId: variantId, shopifyHandle: handle },
  });

  return { productId, variantId, handle, finalPrice };
}

/**
 * Pushes only the bundle's status (ACTIVE → ACTIVE, anything else → DRAFT,
 * Shopify has no "PAUSED") to the Shopify products of the given standalone
 * bundles. Used when the status changes without a full save (bundles list
 * toggle / bulk actions), and as a fallback when the full sync fails, so a
 * paused bundle never stays purchasable in the store. Non-standalone ids and
 * bundles that were never synced are skipped. Returns the ids that failed.
 */
export async function syncStandaloneBundleStatus(
  admin: any,
  shop: string,
  bundleIds: string[],
): Promise<string[]> {
  if (bundleIds.length === 0) return [];

  const bundles = await db.bundle.findMany({
    where: { id: { in: bundleIds }, shop, bundleType: "STANDALONE_BUNDLE" },
    select: { id: true, status: true, standaloneBundleProduct: { select: { shopifyProductId: true } } },
  });

  const failed: string[] = [];
  for (const bundle of bundles) {
    const productId = bundle.standaloneBundleProduct?.shopifyProductId;
    if (!productId) continue;
    const status = bundle.status === "ACTIVE" ? "ACTIVE" : "DRAFT";
    try {
      const response = await admin.graphql(
        `#graphql
        mutation productUpdateStatus($product: ProductUpdateInput!) {
          productUpdate(product: $product) {
            userErrors { field message }
          }
        }`,
        { variables: { product: { id: productId, status } } },
      );
      const json = await response.json();
      const errors = json?.data?.productUpdate?.userErrors;
      if (json?.errors || errors?.length) {
        console.error("[Bundler] Standalone bundle status update errors:", bundle.id, json?.errors, errors);
        failed.push(bundle.id);
      }
    } catch (err) {
      console.error("[Bundler] Standalone bundle status update failed:", bundle.id, err);
      failed.push(bundle.id);
    }
  }
  return failed;
}

/**
 * Deletes the Shopify product created for a standalone bundle. Safe to call
 * even if no product was ever synced.
 */
export async function deleteStandaloneBundleProduct(admin: any, shopifyProductId: string | null | undefined) {
  if (!shopifyProductId) return;
  try {
    await admin.graphql(
      `#graphql
      mutation productDelete($input: ProductDeleteInput!) {
        productDelete(input: $input) {
          userErrors { field message }
        }
      }`,
      { variables: { input: { id: shopifyProductId } } },
    );
  } catch (err) {
    console.error("[Bundler] Standalone bundle product delete failed:", err);
  }
}
