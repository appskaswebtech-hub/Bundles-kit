import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useEffect, useMemo } from "react";
import {
  Page,
  Text,
  Badge,
  BlockStack,
  InlineStack,
  Button,
  TextField,
  Select,
  Divider,
  Banner,
  Link,
  Thumbnail,
} from "@shopify/polaris";
import { DeleteIcon, ImageIcon, PlusIcon } from "@shopify/polaris-icons";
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
import { findBundleProducts, syncStandaloneBundleProduct, syncStandaloneBundleStatus, deleteStandaloneBundleProduct } from "../utils/syncStandaloneBundleProduct.server";
import { calcBundleTotal } from "../utils/bundlePricing";
import {
  hasEnoughBundleProducts,
  MIN_STANDALONE_BUNDLE_PRODUCTS as MIN_PRODUCTS,
  MIN_STANDALONE_BUNDLE_PRODUCTS_MESSAGE as MIN_PRODUCTS_MESSAGE,
} from "../utils/bundleValidation";
import { atLeastOne, cleanDecimal, cleanWhole, discountError } from "../utils/numberField";
import { formatMoney } from "../utils/currency";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { useThemeWidget } from "../utils/themeWidget";
import { EditorFold, EditorIcon, EDITOR_ICONS, editorCss } from "../components/BundleEditorUI";
import { HelpTip } from "../components/HelpTip";
import { StandaloneBundlePreview } from "../components/StandaloneBundlePreview";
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

  const shopCurrency = await getShopCurrency(admin, shop);

  return json({ bundle, itemsData, shop, shopCurrency });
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

      const valueError = discountError(data.discountType, data.discountValue);
      if (valueError) return json({ success: false, error: valueError }, { status: 400 });

      const bundleProductIds = await findBundleProducts(
        admin,
        data.items.map((item: any) => item.productId),
      );
      if (bundleProductIds.length > 0) {
        return json(
          { success: false, error: "A bundle can't be inside another bundle.", bundleProductIds },
          { status: 400 },
        );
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
            defaultQuantity: atLeastOne(item.defaultQuantity),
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
  const { bundle, itemsData, shop, shopCurrency } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    success?: boolean;
    error?: string;
    warning?: string;
    createdPath?: string;
    nameError?: { name: string; message: string };
    bundleProductIds?: string[];
  }>();
  useOpenCreatedBundle(actionData);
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
  const contentsBlock = useThemeWidget("BUNDLE_CONTENTS");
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
        // No longer shown: it never changed the product. Kept as it was saved.
        unlisted: bundle.unlistedOnShopify ?? false,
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
    { label: "% off the total", value: "PERCENTAGE" },
    { label: "$ off the total", value: "FIXED_AMOUNT" },
    { label: "$ for the whole bundle", value: "FIXED_PRICE" },
  ];

  const statusOptions = [
    { label: "Active", value: "ACTIVE" },
    { label: "Paused", value: "PAUSED" },
  ];

  const savings = subtotal - final;
  // Refused on the last save; the message goes away once they are removed.
  const bundlesInside = items.filter((i) => actionData?.bundleProductIds?.includes(i.productId));
  const plainDescription = description.trim();
  const shortDescription =
    plainDescription.length > 80 ? `${plainDescription.slice(0, 80).trim()}...` : plainDescription;
  const valueError = discountError(discountType, discountValue);
  // Only a hint: product prices can change, so saving stays possible.
  const amount = parseFloat(discountValue) || 0;
  const priceHint =
    subtotal <= 0
      ? null
      : discountType === "FIXED_PRICE" && amount > subtotal
        ? `These products cost ${formatMoney(subtotal, shopCurrency)} together, so customers would pay more for the bundle.`
        : discountType === "FIXED_AMOUNT" && amount >= subtotal
          ? `These products cost ${formatMoney(subtotal, shopCurrency)} together, so the bundle would be free.`
          : null;

  return (
    <Page
      title={isNew ? "New standalone bundle" : bundle.name}
      titleMetadata={
        isNew ? undefined : bundle.status === "ACTIVE" ? (
          <Badge tone="success">Active</Badge>
        ) : (
          <Badge tone="attention">Paused</Badge>
        )
      }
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
      <style dangerouslySetInnerHTML={{ __html: editorCss + pageCss }} />
      <div className="be">
        <BlockStack gap="400">
          <div className="be-card be-card--pad">
            <div className="be-two">
              <TextField
                label="Bundle name"
                value={name}
                error={getNameFieldError(actionData, name)}
                onChange={setName}
                helpText="Shown to you in the app"
                autoComplete="off"
              />
              <TextField
                label="Product title"
                value={title}
                onChange={setTitle}
                helpText="Shown to customers as the product name"
                autoComplete="off"
              />
            </div>
          </div>

          <div className="be-card be-card--pad">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.bag} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Products in this bundle<HelpTip text="The products customers get inside this bundle." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">Sold together as one new product</Text>
              </div>
              {items.length > 0 && (
                <Button icon={PlusIcon} onClick={openProductPicker}>Select products</Button>
              )}
            </div>

            {showProductsWarning && (
              <Banner tone="critical">
                <p>{MIN_PRODUCTS_MESSAGE}</p>
              </Banner>
            )}

            {bundlesInside.length > 0 && (
              <Banner tone="critical">
                <p>
                  {bundlesInside.map((i) => `"${i.title}"`).join(", ")}{" "}
                  {bundlesInside.length === 1 ? "is already a bundle" : "are already bundles"}.
                  Shopify doesn&apos;t allow a bundle inside another bundle. Remove{" "}
                  {bundlesInside.length === 1 ? "it" : "them"} and choose normal products.
                </p>
              </Banner>
            )}

            {items.length === 0 && (
              <div className="sb-none">
                <Text as="p" fontWeight="semibold">No products selected yet</Text>
                <Text as="p" variant="bodySm" tone="subdued">Add the products customers will get in this bundle.</Text>
                <Button variant="primary" icon={PlusIcon} onClick={openProductPicker}>Select products</Button>
              </div>
            )}

            {items.map((item: any) => (
              <div className="be-item" key={item.productId}>
                <Thumbnail source={item.image || ImageIcon} alt={item.title} size="small" />
                <div className="be-head__text">
                  <Text as="p" fontWeight="semibold">{item.title}</Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {formatMoney(item.price, shopCurrency)} each
                  </Text>
                </div>
                <span className="be-item__qty" aria-hidden="true">Qty</span>
                <div className="be-w-num">
                  <TextField
                    label={`Quantity of ${item.title}`}
                    labelHidden
                    type="number"
                    value={String(item.defaultQuantity)}
                    onChange={(val) =>
                      updateItem(item.productId, "defaultQuantity", atLeastOne(cleanWhole(val)))
                    }
                    min={1}
                    autoComplete="off"
                  />
                </div>
                <Button
                  variant="tertiary"
                  icon={DeleteIcon}
                  accessibilityLabel={`Remove ${item.title}`}
                  onClick={() => removeItem(item.productId)}
                />
              </div>
            ))}
          </div>

          <div className="be-card be-card--pad">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.tag} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Bundle price<HelpTip text="The discount is taken off the price of all the products together. For example, $100 of products with 10% off costs $90." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">Customers pay this price for the new product</Text>
              </div>
            </div>
            <div className="be-sentence">
              <span>{discountType === "FIXED_PRICE" ? "Sell for" : "Take"}</span>
              <div className="be-w-price">
                <TextField
                  label="Discount value"
                  labelHidden
                  type="number"
                  value={discountValue}
                  min={0}
                  max={discountType === "PERCENTAGE" ? 100 : undefined}
                  error={Boolean(valueError)}
                  onChange={(val) => setDiscountValue(cleanDecimal(val))}
                  autoComplete="off"
                />
              </div>
              <div className="be-w-total">
                <Select
                  label="Discount type"
                  labelHidden
                  options={discountTypeOptions}
                  value={discountType}
                  onChange={setDiscountType}
                />
              </div>
            </div>
            {valueError && (
              <Text as="p" variant="bodySm" tone="critical">{valueError}</Text>
            )}
            {!valueError && priceHint && (
              <Text as="p" variant="bodySm" tone="caution">{priceHint}</Text>
            )}
            <div className="be-total">
              <span>Bundle price</span>
              <div className="be-total__end">
                {savings >= 0.005 && (
                  <>
                    <span className="be-save">Save {formatMoney(savings, shopCurrency)}</span>
                    <s>{formatMoney(subtotal, shopCurrency)}</s>
                  </>
                )}
                <strong>{formatMoney(final, shopCurrency)}</strong>
              </div>
            </div>
          </div>

          <div className="be-card">
            <EditorFold
              id="description"
              icon={EDITOR_ICONS.text}
              title="Product description"
              summary={shortDescription || "Not added yet"}
              help="Customers read this text on the page of the new product."
            >
              <TextField
                label="Description"
                value={description}
                onChange={setDescription}
                multiline={4}
                autoComplete="off"
              />
            </EditorFold>

            <EditorFold
              id="status"
              icon={EDITOR_ICONS.eye}
              title="Status"
              summary={status === "ACTIVE" ? "Active, customers can buy it" : "Paused, not shown in your store"}
              help="Pause the bundle to take its product out of your store. Nothing is deleted."
            >
              <Select
                label="Bundle status"
                options={statusOptions}
                value={status}
                onChange={setStatus}
              />
            </EditorFold>
          </div>
        </BlockStack>

        <div className="be-side">
          <StandaloneBundlePreview
            title={title}
            items={items}
            subtotal={subtotal}
            final={final}
            currency={shopCurrency}
          />
          <div className="be-card be-card--pad">
            {adminProductUrl ? (
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">Product in your store</Text>
                <Text as="p" tone="subdued">Updated each time you save.</Text>
                <InlineStack gap="400">
                  <Link url={adminProductUrl} target="_blank" removeUnderline>View in admin</Link>
                  {storefrontProductUrl && (
                    <Link url={storefrontProductUrl} target="_blank" removeUnderline>View in store</Link>
                  )}
                </InlineStack>
                {contentsBlock && (
                  <>
                    <Divider />
                    <Text as="p" tone="subdued">
                      Can&apos;t see &quot;This bundle includes&quot; in your store? Add the {contentsBlock.name} block to your theme once.
                    </Text>
                    <Link url={contentsBlock.url} target="_blank" removeUnderline>Add to my theme</Link>
                  </>
                )}
              </BlockStack>
            ) : (
              <BlockStack gap="100">
                <Text as="h2" variant="headingSm">What happens when you save</Text>
                <Text as="p" tone="subdued">
                  The app creates a new product in your store. Customers buy it like any other product.
                </Text>
              </BlockStack>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

const pageCss = `
.sb-none { display: grid; justify-items: center; gap: 4px; padding: 30px 20px; border: 1.5px dashed #cfcadf; border-radius: 12px; text-align: center; }
.sb-none .Polaris-Button { margin-top: 10px; }
`;
