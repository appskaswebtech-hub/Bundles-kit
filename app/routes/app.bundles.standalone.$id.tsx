import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useCallback, useEffect, useMemo } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  Box,
  InlineStack,
  InlineGrid,
  Button,
  TextField,
  Select,
  Divider,
  Banner,
  Link,
  Icon,
  Thumbnail,
} from "@shopify/polaris";
import { DeleteIcon, PlusIcon, ProductFilledIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { activationLimitError } from "../utils/planLimit.server";
import { bundleDeleteError } from "../utils/bundleDelete.server";
import {
  getNameFieldError,
  NEW_BUNDLE_ID,
  useBundleBackAction,
  useOpenCreatedBundle,
} from "../utils/bundleRoutes";
import { createThenSave, newBundleDraft, rejectBundleName } from "../utils/newBundle.server";
import { syncStandaloneBundleProduct, syncStandaloneBundleStatus, deleteStandaloneBundleProduct } from "../utils/syncStandaloneBundleProduct.server";
import { calcBundleTotal } from "../utils/bundlePricing";
import {
  hasEnoughBundleProducts,
  MIN_STANDALONE_BUNDLE_PRODUCTS as MIN_PRODUCTS,
  MIN_STANDALONE_BUNDLE_PRODUCTS_MESSAGE as MIN_PRODUCTS_MESSAGE,
} from "../utils/bundleValidation";
import { useAppBridge } from "@shopify/app-bridge-react";

// ──────────────────────────────────────────────
// LOADER
// ──────────────────────────────────────────────
export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const isNew = params.id === NEW_BUNDLE_ID;
  const saved = isNew ? null : await db.bundle.findFirst({
    where: { id: params.id, shop, bundleType: "STANDALONE_BUNDLE" },
    include: {
      standaloneBundleProduct: true,
      standaloneBundleItems: { orderBy: { sortOrder: "asc" } },
    },
  });

  // Not saved yet: the editor opens with starting values, nothing is stored.
  const bundle = isNew
    ? ((await newBundleDraft(
        shop,
        "STANDALONE_BUNDLE",
      )) as unknown as NonNullable<typeof saved>)
    : saved;

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  let itemsData: any[] = [];

  if (bundle.standaloneBundleItems.length > 0) {
    const gids = bundle.standaloneBundleItems.map(
      (i) => `gid://shopify/Product/${i.productId}`,
    );

    const response = await admin.graphql(
      `#graphql
      query getProducts($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            title
            featuredImage { url }
            variants(first: 1) {
              nodes { id price }
            }
          }
        }
      }`,
      { variables: { ids: gids } },
    );
    const responseJson = await response.json();
    const nodes = responseJson.data?.nodes || [];

    const byId: Record<string, any> = {};
    nodes.filter(Boolean).forEach((p: any) => {
      byId[p.id.split("/").pop()] = p;
    });

    itemsData = bundle.standaloneBundleItems.map((item) => {
      const p = byId[item.productId];
      const liveVariant = p?.variants?.nodes?.[0];
      return {
        rowId: item.id,
        productId: item.productId,
        variantId: item.variantId || liveVariant?.id?.split("/").pop() || null,
        title: p?.title || item.title || "Unknown product",
        image: p?.featuredImage?.url || item.imageUrl || null,
        price: liveVariant?.price ? parseFloat(liveVariant.price) : 0,
        defaultQuantity: item.defaultQuantity,
        minQuantity: item.minQuantity,
        maxQuantity: item.maxQuantity,
      };
    });
  }

  return json({ bundle, itemsData, shop });
};

// ──────────────────────────────────────────────
// ACTION
// ──────────────────────────────────────────────
const editAction = async ({ params, request }: ActionFunctionArgs): Promise<Response> => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  if (intent === "delete") {
    const deleteError = await bundleDeleteError(params.id!);
    if (deleteError) return json({ success: false, error: deleteError }, { status: 409 });

    const existing = await db.standaloneBundleProduct.findUnique({ where: { bundleId: params.id } });
    await db.bundle.delete({ where: { id: params.id } });

    if (existing?.shopifyProductId) {
      await deleteStandaloneBundleProduct(admin, existing.shopifyProductId);
    }

    return redirect("/app/bundles");
  }

  if (intent === "save") {
    try {
      const data = JSON.parse(formData.get("data") as string);
      const nameRejected = await rejectBundleName(shop, data.name, params.id!);
      if (nameRejected) return nameRejected;

      // A standalone bundle needs at least 1 product — reject before anything is
      // written or synced to Shopify.
      if (!hasEnoughBundleProducts(data.items, MIN_PRODUCTS)) {
        return json({ success: false, error: MIN_PRODUCTS_MESSAGE }, { status: 400 });
      }

      if (data.status === "ACTIVE") {
        const limitError = await activationLimitError(shop, [params.id!]);
        if (limitError) return json({ success: false, error: limitError }, { status: 403 });
      }

      await db.bundle.update({
        where: { id: params.id },
        data: {
          name: data.name.trim(),
          title: data.title,
          status: data.status,
          unlistedOnShopify: !!data.unlisted,
        },
      });

      // The bundle card's image defaults to the first component's image —
      // no separate image upload flow exists yet.
      const featuredImageUrl = data.items?.[0]?.image || null;

      await db.standaloneBundleProduct.update({
        where: { bundleId: params.id! },
        data: {
          description: data.description || null,
          featuredImageUrl,
          discountType: data.discountType,
          discountValue: parseFloat(data.discountValue) || 0,
        },
      });

      await db.standaloneBundleItem.deleteMany({ where: { bundleId: params.id } });
      if (data.items?.length) {
        await db.standaloneBundleItem.createMany({
          data: data.items.map((item: any, idx: number) => ({
            shop,
            bundleId: params.id!,
            productId: item.productId,
            variantId: item.variantId || null,
            title: item.title || null,
            imageUrl: item.image || null,
            defaultQuantity: parseInt(item.defaultQuantity, 10) || 1,
            minQuantity: parseInt(item.minQuantity, 10) || 0,
            maxQuantity: item.maxQuantity ? parseInt(item.maxQuantity, 10) : null,
            sortOrder: idx,
          })),
        });
      }

      try {
        const syncResult = await syncStandaloneBundleProduct(admin, shop, params.id!);
        if (syncResult && "error" in syncResult) {
          // The full sync bails out before it sets the product status — still
          // push the status so a paused bundle doesn't stay live in the store.
          await syncStandaloneBundleStatus(admin, shop, [params.id!]);
          return json({ success: true, warning: syncResult.error });
        }
      } catch (err: any) {
        console.error("[Bundler] Standalone bundle product sync failed:", err);
        await syncStandaloneBundleStatus(admin, shop, [params.id!]);
        const detail = err?.message ? ` (${err.message})` : "";
        return json({
          success: true,
          warning: `Bundle saved, but syncing it to Shopify failed${detail}. Please try saving again.`,
        });
      }

      return json({ success: true });
    } catch (err) {
      console.error("[StandaloneBundleEdit] Save failed:", err);
      return json({ success: false, error: "Failed to save bundle. Please try again." }, { status: 500 });
    }
  }

  return json({ error: "Unknown intent" }, { status: 400 });
};

export const action = (args: ActionFunctionArgs) =>
  args.params.id === NEW_BUNDLE_ID
    ? createThenSave(args, ["STANDALONE_BUNDLE"], editAction)
    : editAction(args);

// ──────────────────────────────────────────────
// COMPONENT
// ──────────────────────────────────────────────
export default function StandaloneBundleEdit() {
  const { bundle, itemsData, shop } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    success?: boolean;
    error?: string;
    warning?: string;
    createdPath?: string;
    nameError?: { name: string; message: string };
  }>();
  useOpenCreatedBundle(actionData);
  const navigate = useNavigate();
  const backAction = useBundleBackAction();
  const isNew = bundle.id === NEW_BUNDLE_ID;
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";
  const shopify = useAppBridge();

  useEffect(() => {
    if (!actionData) return;
    if (actionData.warning) {
      shopify.toast.show(actionData.warning, { isError: true, duration: 6000 });
    } else if (actionData.success) {
      shopify.toast.show("Bundle saved successfully!", { duration: 3000 });
    } else if (actionData.error) {
      shopify.toast.show(actionData.error, { isError: true, duration: 4000 });
    }
  }, [actionData]);

  const [name, setName] = useState(bundle.name);
  const [title, setTitle] = useState(bundle.title);
  // Older bundles may still be saved as DRAFT: show them as Paused.
  const [status, setStatus] = useState(bundle.status === "ACTIVE" ? "ACTIVE" : "PAUSED");
  const [unlisted, setUnlisted] = useState<boolean>(bundle.unlistedOnShopify ?? false);
  const [description, setDescription] = useState(bundle.standaloneBundleProduct?.description || "");
  const [discountType, setDiscountType] = useState(bundle.standaloneBundleProduct?.discountType || "PERCENTAGE");
  const [discountValue, setDiscountValue] = useState(
    String(bundle.standaloneBundleProduct?.discountValue ?? 0),
  );
  const [items, setItems] = useState<any[]>(itemsData);
  // Shown after a save attempt with too few products; hides once a product is selected.
  const [triedSaveWithTooFew, setTriedSaveWithTooFew] = useState(false);
  const showProductsWarning = triedSaveWithTooFew && !hasEnoughBundleProducts(items, MIN_PRODUCTS);

  const shopifyProductId = bundle.standaloneBundleProduct?.shopifyProductId;
  const shopifyHandle = bundle.standaloneBundleProduct?.shopifyHandle;
  const adminProductUrl = shopifyProductId
    ? `https://${shop}/admin/products/${shopifyProductId.split("/").pop()}`
    : null;
  const storefrontProductUrl = shopifyHandle ? `https://${shop}/products/${shopifyHandle}` : null;

  const openProductPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        selectionIds: items.map((i: any) => ({ id: `gid://shopify/Product/${i.productId}` })),
      });

      if (selected && selected.length > 0) {
        const existingIds = new Set(items.map((i: any) => i.productId));
        const newItems = selected
          .filter((p: any) => !existingIds.has(p.id.split("/").pop()))
          .map((p: any) => {
            const variant = p.variants?.[0];
            return {
              rowId: crypto.randomUUID(),
              productId: p.id.split("/").pop(),
              variantId: variant?.id ? variant.id.split("/").pop() : null,
              title: p.title,
              image: p.images?.[0]?.originalSrc || null,
              price: variant?.price ? parseFloat(variant.price) : 0,
              defaultQuantity: 1,
              minQuantity: 0,
              maxQuantity: null,
            };
          });
        setItems((prev) => [...prev, ...newItems]);
      }
    } catch (err) {
      console.error("Picker error:", err);
    }
  };

  const removeItem = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const updateItem = (productId: string, field: string, value: any) => {
    setItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, [field]: value } : i)),
    );
  };

  const { subtotal, final } = useMemo(
    () => calcBundleTotal(items, discountType, parseFloat(discountValue) || 0),
    [items, discountType, discountValue],
  );

  const handleSave = () => {
    if (!hasEnoughBundleProducts(items, MIN_PRODUCTS)) {
      setTriedSaveWithTooFew(true);
      shopify.toast.show(MIN_PRODUCTS_MESSAGE, { isError: true, duration: 4000 });
      return;
    }
    const formData = new FormData();
    formData.set("intent", "save");
    formData.set(
      "data",
      JSON.stringify({
        name,
        title,
        status,
        unlisted,
        description,
        discountType,
        discountValue,
        items,
      }),
    );
    submit(formData, { method: "post" });
  };

  const handleDelete = () => {
    if (!confirm("Are you sure you want to delete this bundle?")) return;
    const formData = new FormData();
    formData.set("intent", "delete");
    submit(formData, { method: "post" });
  };

  const discountTypeOptions = [
    { label: "Percentage off bundle total (%)", value: "PERCENTAGE" },
    { label: "Fixed amount off bundle total ($)", value: "FIXED_AMOUNT" },
    { label: "Fixed total bundle price ($)", value: "FIXED_PRICE" },
  ];

  const statusOptions = [
    { label: "Active", value: "ACTIVE" },
    { label: "Paused", value: "PAUSED" },
  ];

  return (
    <Page
      title="Standalone product bundle"
      backAction={backAction}
      primaryAction={{
        content: "Save bundle",
        loading: isSaving,
        onAction: handleSave,
      }}
      secondaryActions={isNew ? [] : [
        {
          content: "Delete",
          destructive: true,
          onAction: handleDelete,
        },
      ]}
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Banner tone="info" onDismiss={() => {}}>
              <p>
                Saving creates (or updates) a real product in your catalog, priced at the
                bundle's discounted total below — customers buy it like any other product.
              </p>
            </Banner>

            {/* General Information */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  General information
                </Text>
                <TextField
                  label="Bundle name"
                  value={name}
                  error={getNameFieldError(actionData, name)}
                  onChange={setName}
                  helpText="Used to identify this bundle in your admin and at checkout."
                  autoComplete="off"
                />
                <InlineGrid columns={2} gap="400">
                  <TextField
                    label="Title"
                    value={title}
                    onChange={setTitle}
                    helpText="Shown as the bundle's product title."
                    autoComplete="off"
                  />
                  <Select
                    label="Bundle status"
                    options={statusOptions}
                    value={status}
                    onChange={setStatus}
                    helpText="Paused bundles are not reachable on the storefront."
                  />
                   
                </InlineGrid>
               
              </BlockStack>
              <div style={{ marginTop: "16px" }}>
  {/* Unlist product */}
  <label className="unlist-check">
    <input
      className="unlist-check-in"
      type="checkbox"
      name="unlist-product"
      checked={unlisted}
      onChange={(e) => setUnlisted(e.target.checked)}
    />
    <span>Unlisted Product on admin</span>
  </label>

  <p style={{ marginTop: "8px", color: "#6d7175", fontSize: "13px" }}>
    If you want to make your standalone bundle product unlisted on the admin
    site, use this checkbox. It will update the status of this bundle, and it
    will no longer show on your store, while the status in the app dashboard
    will continue to show as active.
  </p>
</div>
              
            </Card>
             
            
            {/* Bundle product */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Bundle product
                </Text>
                {adminProductUrl ? (
                  <Box
                    padding="300"
                    background="bg-surface-secondary"
                    borderRadius="200"
                    borderWidth="025"
                    borderColor="border"
                  >
                    <InlineStack align="space-between" blockAlign="center">
                      <Text as="span" variant="bodySm" tone="subdued">
                        Synced to your catalog
                      </Text>
                      <InlineStack gap="300">
                        <Link url={adminProductUrl} target="_blank" removeUnderline>
                          View in admin
                        </Link>
                        {storefrontProductUrl && (
                          <Link url={storefrontProductUrl} target="_blank" removeUnderline>
                            View on storefront
                          </Link>
                        )}
                      </InlineStack>
                    </InlineStack>
                  </Box>
                ) : (
                  <Text as="p" tone="subdued">
                    The product will be created in your catalog the first time you save with
                    at least one bundle product selected below.
                  </Text>
                )}
                <TextField
                  label="Description"
                  value={description}
                  onChange={setDescription}
                  helpText="Used as the product description."
                  multiline={4}
                  autoComplete="off"
                />
              </BlockStack>
            </Card>

            {/* Bundle products */}
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <InlineStack gap="200" blockAlign="center">
                    <Icon source={ProductFilledIcon} tone="subdued" />
                    <Text as="h2" variant="headingMd">
                      Bundle products
                    </Text>
                  </InlineStack>
                  <Button icon={PlusIcon} onClick={openProductPicker}>
                    Select products
                  </Button>
                </InlineStack>

                {showProductsWarning && (
                  <Banner tone="critical">
                    <p>{MIN_PRODUCTS_MESSAGE}</p>
                  </Banner>
                )}

                {items.length === 0 ? (
                  <Text as="p" tone="subdued">
                    No products selected yet. Add at least one product to build a bundle.
                  </Text>
                ) : (
                  <BlockStack gap="300">
                    {items.map((item: any) => (
                      <Box
                        key={item.productId}
                        padding="300"
                        borderWidth="025"
                        borderColor="border"
                        borderRadius="200"
                      >
                        <InlineStack align="space-between" blockAlign="center" gap="300" wrap={false}>
                          <InlineStack gap="300" blockAlign="center" wrap={false}>
                            <Thumbnail
                              source={item.image || ""}
                              alt={item.title}
                              size="small"
                            />
                            <BlockStack gap="0">
                              <Text as="p" variant="bodyMd" fontWeight="semibold">
                                {item.title}
                              </Text>
                              <Text as="p" variant="bodySm" tone="subdued">
                                ${item.price.toFixed(2)} each
                              </Text>
                            </BlockStack>
                          </InlineStack>

                          <InlineStack gap="200" blockAlign="center" wrap={false}>
                            <Box minWidth="90px">
                              <TextField
                                label="Qty"
                                labelHidden
                                type="number"
                                value={String(item.defaultQuantity)}
                                onChange={(val) =>
                                  updateItem(item.productId, "defaultQuantity", parseInt(val, 10) || 1)
                                }
                                autoComplete="off"
                              />
                            </Box>
                            <Button
                              variant="plain"
                              tone="critical"
                              icon={DeleteIcon}
                              accessibilityLabel={`Remove ${item.title}`}
                              onClick={() => removeItem(item.productId)}
                            />
                          </InlineStack>
                        </InlineStack>
                      </Box>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            </Card>

            {/* Pricing */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Bundle pricing
                </Text>
                <InlineGrid columns={2} gap="400">
                  <Select
                    label="Discount"
                    options={discountTypeOptions}
                    value={discountType}
                    onChange={setDiscountType}
                  />
                  <TextField
                    label="Value"
                    type="number"
                    value={discountValue}
                    onChange={setDiscountValue}
                    suffix={discountType === "PERCENTAGE" ? "%" : "$"}
                    autoComplete="off"
                  />
                </InlineGrid>
                <Divider />
                <InlineStack align="space-between">
                  <Text as="span" tone="subdued">
                    Components subtotal
                  </Text>
                  <Text as="span" tone="subdued">
                    ${subtotal.toFixed(2)}
                  </Text>
                </InlineStack>
                <InlineStack align="space-between">
                  <Text as="span" variant="headingSm">
                    Bundle price
                  </Text>
                  <Text as="span" variant="headingSm">
                    ${final.toFixed(2)}
                  </Text>
                </InlineStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
