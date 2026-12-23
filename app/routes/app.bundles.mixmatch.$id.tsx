import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useFetcher, useNavigation, useActionData } from "@remix-run/react";
import { useState, useEffect } from "react";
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
  Icon,
  Thumbnail,
  Checkbox,
  Badge,
  DropZone,
  Spinner,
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
import { useAppBridge } from "@shopify/app-bridge-react";
import { MixMatchWidgetPreview } from "../components/MixMatchWidgetPreview";
import { syncBundleConfigToDiscount, deleteShopifyDiscount } from "../utils/syncDiscount.server";
import { hasEnoughBundleProducts, MIN_BUNDLE_PRODUCTS_MESSAGE } from "../utils/bundleValidation";
import { buildShortcode, canUseShortcode } from "../utils/shortcode.server";
import { checkAppAccess } from "../utils/checkAccess.server";
import { MIX_MATCH_TYPES } from "../utils/mixMatch.server";
import { uploadImageToShopify } from "../utils/uploadImage.server";
import { syncMixMatchParentProduct, deleteMixMatchParentProduct } from "../utils/mixMatchParentProduct.server";

// Returns an error message, or null if the payload is valid. Shared by client + server.
function validateMixMatch(data: any): string | null {
  if (!hasEnoughBundleProducts(data.items)) return MIN_BUNDLE_PRODUCTS_MESSAGE;

  const minItems = parseInt(data.minItems, 10);
  const maxItems = data.maxItems === "" || data.maxItems == null ? null : parseInt(data.maxItems, 10);
  if (!minItems || minItems < 1) return "Minimum items must be at least 1.";
  if (maxItems !== null && (isNaN(maxItems) || maxItems < minItems)) {
    return "Maximum items must be empty or greater than or equal to minimum items.";
  }

  if (data.bundleType === "TIERED_MIX_MATCH") {
    const tiers = data.tiers || [];
    if (tiers.length === 0) return "Add at least one discount tier.";
    const quantities = tiers.map((t: any) => parseInt(t.quantity, 10));
    if (quantities.some((q: number) => !q || q < 1)) return "Each tier needs a quantity of at least 1.";
    if (new Set(quantities).size !== quantities.length) return "Two tiers can't have the same quantity.";
    if (maxItems !== null && quantities.some((q: number) => q > maxItems)) {
      return "A tier quantity can't be greater than maximum items.";
    }
  } else if (data.discountType === "FIXED_PRICE" && maxItems !== minItems) {
    // A fixed bundle price only makes sense for an exact item count.
    return "Fixed bundle price requires minimum and maximum items to be the same.";
  }
  return null;
}

// ──────────────────────────────────────────────
// LOADER
// ──────────────────────────────────────────────
export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const { activePlan } = await checkAppAccess(admin, billing);

  const isNew = params.id === NEW_BUNDLE_ID;
  const saved = isNew ? null : await db.bundle.findFirst({
    where: { id: params.id, shop, bundleType: { in: MIX_MATCH_TYPES } },
    include: {
      mixMatchSettings: true,
      mixMatchItems: { orderBy: { sortOrder: "asc" } },
      mixMatchTiers: { orderBy: { sortOrder: "asc" } },
    },
  });

  // Not saved yet: the editor opens with starting values, nothing is stored.
  const bundle = isNew
    ? ((await newBundleDraft(
        shop,
        new URL(request.url).searchParams.get("type") === "TIERED_MIX_MATCH" ? "TIERED_MIX_MATCH" : "MIX_MATCH",
      )) as unknown as NonNullable<typeof saved>)
    : saved;

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  let itemsData: any[] = [];

  if (bundle.mixMatchItems.length > 0) {
    const gids = bundle.mixMatchItems.map((i) => `gid://shopify/Product/${i.productId}`);

    const response = await admin.graphql(
      `#graphql
      query getProducts($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            title
            handle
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

    itemsData = bundle.mixMatchItems.map((item) => {
      const p = byId[item.productId];
      const liveVariant = p?.variants?.nodes?.[0];
      return {
        productId: item.productId,
        productHandle: p?.handle || item.productHandle || null,
        title: p?.title || item.title || "Unknown product",
        image: p?.featuredImage?.url || item.imageUrl || null,
        price: liveVariant?.price ? parseFloat(liveVariant.price) : 0,
        variantIds: item.variantIds ? JSON.parse(item.variantIds) : null,
      };
    });
  }

  return json({
    bundle,
    itemsData,
    shop,
    shortcode: buildShortcode(bundle.id),
    shortcodeAllowed: await canUseShortcode(activePlan, shop),
  });
};

// ──────────────────────────────────────────────
// ACTION
// ──────────────────────────────────────────────
const editAction = async ({ params, request }: ActionFunctionArgs): Promise<Response> => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  // Bundle line image — only uploads and returns the URL; it is stored on Save.
  if (intent === "uploadImage") {
    const file = formData.get("image");
    if (!(file instanceof File) || file.size === 0) {
      return json({ imageUrl: null, error: "Please choose an image." }, { status: 400 });
    }
    try {
      return json({ imageUrl: await uploadImageToShopify(admin, file), error: null });
    } catch (err) {
      console.error("[MixMatchBundleEdit] Image upload failed:", err);
      const message = err instanceof Error ? err.message : "Image upload failed.";
      return json({ imageUrl: null, error: message }, { status: 400 });
    }
  }

  const existing = await db.bundle.findFirst({
    where: { id: params.id, shop, bundleType: { in: MIX_MATCH_TYPES } },
    select: { id: true, bundleType: true },
  });
  if (!existing) return json({ success: false, error: "Bundle not found." }, { status: 404 });

  if (intent === "delete") {
    const deleteError = await bundleDeleteError(existing.id);
    if (deleteError) return json({ success: false, error: deleteError }, { status: 409 });

    const parent = await db.mixMatchSettings.findUnique({
      where: { bundleId: existing.id },
      select: { parentProductId: true },
    });
    await db.bundle.delete({ where: { id: existing.id } });
    await deleteMixMatchParentProduct(admin, parent?.parentProductId);

    const remainingCount = await db.bundle.count({
      where: { shop, status: "ACTIVE" },
    });

    try {
      if (remainingCount === 0) {
        await deleteShopifyDiscount(admin, shop);
      } else {
        await syncBundleConfigToDiscount(admin, shop);
      }
    } catch (err) {
      console.error("[Bundler] Post-delete sync failed:", err);
    }

    return redirect("/app/bundles");
  }

  if (intent === "save") {
    try {
      const data = JSON.parse(formData.get("data") as string);
      const nameRejected = await rejectBundleName(shop, data.name, existing.id);
      if (nameRejected) return nameRejected;
      // bundleType is fixed at creation — never trust the client for it.
      data.bundleType = existing.bundleType;

      const error = validateMixMatch(data);
      if (error) return json({ success: false, error }, { status: 400 });

      const minItems = parseInt(data.minItems, 10);
      const maxItems = data.maxItems === "" || data.maxItems == null ? null : parseInt(data.maxItems, 10);
      const previous = await db.mixMatchSettings.findUnique({
        where: { bundleId: existing.id },
        select: { bundleImageUrl: true },
      });

      if (data.status === "ACTIVE") {
        const limitError = await activationLimitError(shop, [existing.id]);
        if (limitError) return json({ success: false, error: limitError }, { status: 403 });
      }

      await db.bundle.update({
        where: { id: existing.id },
        data: {
          name: data.name.trim(),
          title: data.title,
          status: data.status,
          showWidget: data.showWidget,
          prioritySequence: parseInt(data.prioritySequence) || 1,
          shortcode: buildShortcode(existing.id),
        },
      });

      const settings = {
        description: data.description || null,
        minItems,
        maxItems,
        allowDuplicates: !!data.allowDuplicates,
        discountType: data.discountType,
        discountValue: parseFloat(data.discountValue) || 0,
        progressText: data.progressText,
        completeText: data.completeText,
        totalPriceTemplate: data.totalPriceTemplate,
        ctaButtonText: data.ctaButtonText,
        textUnderCta: data.textUnderCta,
        displayAsBundleLine: !!data.displayAsBundleLine,
        bundleImageUrl: data.bundleImageUrl || null,
      };
      await db.mixMatchSettings.upsert({
        where: { bundleId: existing.id },
        create: { shop, bundleId: existing.id, ...settings },
        update: settings,
      });

      await db.mixMatchItem.deleteMany({ where: { bundleId: existing.id } });
      if (data.items?.length) {
        await db.mixMatchItem.createMany({
          data: data.items.map((item: any, idx: number) => ({
            shop,
            bundleId: existing.id,
            productId: item.productId,
            productHandle: item.productHandle || null,
            title: item.title || null,
            imageUrl: item.image || null,
            variantIds: item.variantIds?.length ? JSON.stringify(item.variantIds) : null,
            sortOrder: idx,
          })),
        });
      }

      await db.mixMatchTier.deleteMany({ where: { bundleId: existing.id } });
      if (existing.bundleType === "TIERED_MIX_MATCH" && data.tiers?.length) {
        await db.mixMatchTier.createMany({
          data: data.tiers.map((tier: any, idx: number) => ({
            shop,
            bundleId: existing.id,
            quantity: parseInt(tier.quantity, 10),
            discountType: tier.discountType,
            discountValue: parseFloat(tier.discountValue) || 0,
            label: tier.label || null,
            sortOrder: idx,
          })),
        });
      }

      // Parent product for the "one bundle line" cart display (created,
      // updated or removed to match the toggle).
      const { error: parentError } = await syncMixMatchParentProduct(admin, existing.id, {
        price: (data.items || []).reduce((sum: number, i: any) => sum + (parseFloat(i.price) || 0), 0),
        imageChanged: (previous?.bundleImageUrl || null) !== (data.bundleImageUrl || null),
      });

      try {
        await syncBundleConfigToDiscount(admin, shop);
      } catch (err) {
        console.error("[Bundler] Sync failed (function may not be deployed yet):", err);
      }

      if (parentError) {
        return json({
          success: true,
          warning: `Bundle saved, but the cart bundle line couldn't be set up: ${parentError}`,
        });
      }
      return json({ success: true });
    } catch (err) {
      console.error("[MixMatchBundleEdit] Save failed:", err);
      return json({ success: false, error: "Failed to save bundle. Please try again." }, { status: 500 });
    }
  }

  return json({ error: "Unknown intent" }, { status: 400 });
};

export const action = (args: ActionFunctionArgs) =>
  args.params.id === NEW_BUNDLE_ID
    ? createThenSave(args, MIX_MATCH_TYPES, editAction)
    : editAction(args);

// ──────────────────────────────────────────────
// COMPONENT
// ──────────────────────────────────────────────
export default function MixMatchBundleEdit() {
  const { bundle, itemsData, shortcode, shortcodeAllowed } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    success?: boolean;
    error?: string;
    warning?: string;
    createdPath?: string;
    nameError?: { name: string; message: string };
  }>();
  useOpenCreatedBundle(actionData);
  const backAction = useBundleBackAction();
  const isNew = bundle.id === NEW_BUNDLE_ID;
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";
  const shopify = useAppBridge();
  const isTiered = bundle.bundleType === "TIERED_MIX_MATCH";
  const s = bundle.mixMatchSettings;

  useEffect(() => {
    if (!actionData) return;
    if (actionData.success && actionData.warning) {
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
  const [showWidget, setShowWidget] = useState(bundle.showWidget);
  const [prioritySequence, setPrioritySequence] = useState(String(bundle.prioritySequence));
  const [description, setDescription] = useState(s?.description || "");
  const [minItems, setMinItems] = useState(String(s?.minItems ?? 2));
  const [maxItems, setMaxItems] = useState(s?.maxItems != null ? String(s.maxItems) : "");
  const [allowDuplicates, setAllowDuplicates] = useState(s?.allowDuplicates ?? true);
  const [discountType, setDiscountType] = useState(s?.discountType || "PERCENTAGE");
  const [discountValue, setDiscountValue] = useState(String(s?.discountValue ?? 0));
  const [progressText, setProgressText] = useState(
    s?.progressText || "Add {{remaining}} more item(s) to unlock the bundle",
  );
  const [completeText, setCompleteText] = useState(
    s?.completeText || "Bundle complete! Discount applied at checkout.",
  );
  const [totalPriceTemplate, setTotalPriceTemplate] = useState(
    s?.totalPriceTemplate || "Total: {{original_price}} {{discounted_price}}",
  );
  const [ctaButtonText, setCtaButtonText] = useState(s?.ctaButtonText || "Add bundle to cart");
  const [textUnderCta, setTextUnderCta] = useState(
    s?.textUnderCta || "Discounts will be applied at checkout.",
  );
  const [displayAsBundleLine, setDisplayAsBundleLine] = useState(s?.displayAsBundleLine ?? false);
  const [bundleImageUrl, setBundleImageUrl] = useState(s?.bundleImageUrl || "");
  const imageFetcher = useFetcher<{ imageUrl: string | null; error: string | null }>();
  const isUploadingImage = imageFetcher.state !== "idle";
  const [items, setItems] = useState<any[]>(itemsData);
  const [tiers, setTiers] = useState<any[]>(
    bundle.mixMatchTiers.length > 0
      ? bundle.mixMatchTiers.map((t) => ({
          rowId: t.id,
          quantity: String(t.quantity),
          discountType: t.discountType,
          discountValue: String(t.discountValue),
          label: t.label || "",
        }))
      : [
          { rowId: "new-1", quantity: "2", discountType: "PERCENTAGE", discountValue: "10", label: "" },
          { rowId: "new-2", quantity: "3", discountType: "PERCENTAGE", discountValue: "15", label: "" },
        ],
  );
  const [triedSaveWithTooFew, setTriedSaveWithTooFew] = useState(false);
  const showProductsWarning = triedSaveWithTooFew && !hasEnoughBundleProducts(items);

  const openProductPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        selectionIds: items.map((i: any) => ({
          id: `gid://shopify/Product/${i.productId}`,
          ...(i.variantIds?.length ? { variants: i.variantIds.map((id: string) => ({ id })) } : {}),
        })),
      });

      if (selected) {
        // Picker returns the full selection, so it replaces the pool (keeps order of existing items).
        const next = selected.map((p: any) => {
          const productId = p.id.split("/").pop();
          const prev = items.find((i: any) => i.productId === productId);
          const variants = p.variants || [];
          // Store variant restriction only when the merchant deselected some variants.
          const partial = p.totalVariants && variants.length > 0 && variants.length < p.totalVariants;
          return {
            productId,
            productHandle: p.handle || prev?.productHandle || null,
            title: p.title,
            image: p.images?.[0]?.originalSrc || prev?.image || null,
            price: variants[0]?.price ? parseFloat(variants[0].price) : prev?.price || 0,
            variantIds: partial ? variants.map((v: any) => v.id) : null,
          };
        });
        setItems(next);
      }
    } catch (err) {
      console.error("Picker error:", err);
    }
  };

  useEffect(() => {
    if (imageFetcher.state !== "idle" || !imageFetcher.data) return;
    if (imageFetcher.data.imageUrl) {
      setBundleImageUrl(imageFetcher.data.imageUrl);
      shopify.toast.show("Image uploaded. Save the bundle to apply it.", { duration: 3000 });
    } else if (imageFetcher.data.error) {
      shopify.toast.show(imageFetcher.data.error, { isError: true, duration: 4000 });
    }
  }, [imageFetcher.state, imageFetcher.data]);

  const uploadBundleImage = (_files: File[], accepted: File[]) => {
    const file = accepted[0];
    if (!file) {
      shopify.toast.show("Please upload a PNG, JPG, GIF or WEBP image.", { isError: true });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      shopify.toast.show("Image must be 5 MB or smaller.", { isError: true });
      return;
    }
    const formData = new FormData();
    formData.set("intent", "uploadImage");
    formData.set("image", file);
    imageFetcher.submit(formData, { method: "post", encType: "multipart/form-data" });
  };

  // Shown in the cart when the merchant hasn't uploaded an image.
  const fallbackImage = items[0]?.image || "";

  const removeItem = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const addTier = () => {
    const lastQty = Math.max(0, ...tiers.map((t) => parseInt(t.quantity, 10) || 0));
    setTiers((prev) => [
      ...prev,
      {
        rowId: `new-${Date.now()}`,
        quantity: String(lastQty + 1),
        discountType: "PERCENTAGE",
        discountValue: "0",
        label: "",
      },
    ]);
  };

  const updateTier = (rowId: string, field: string, value: string) => {
    setTiers((prev) => prev.map((t) => (t.rowId === rowId ? { ...t, [field]: value } : t)));
  };

  const removeTier = (rowId: string) => {
    setTiers((prev) => prev.filter((t) => t.rowId !== rowId));
  };

  const buildPayload = () => ({
    bundleType: bundle.bundleType,
    name,
    title,
    status,
    showWidget,
    prioritySequence,
    description,
    minItems,
    maxItems,
    allowDuplicates,
    discountType,
    discountValue,
    progressText,
    completeText,
    totalPriceTemplate,
    ctaButtonText,
    textUnderCta,
    displayAsBundleLine,
    bundleImageUrl,
    items,
    tiers,
  });

  const handleSave = () => {
    const payload = buildPayload();
    const error = validateMixMatch(payload);
    if (error) {
      if (error === MIN_BUNDLE_PRODUCTS_MESSAGE) setTriedSaveWithTooFew(true);
      shopify.toast.show(error, { isError: true, duration: 4000 });
      return;
    }
    const formData = new FormData();
    formData.set("intent", "save");
    formData.set("data", JSON.stringify(payload));
    submit(formData, { method: "post" });
  };

  const handleDelete = () => {
    if (!confirm("Are you sure you want to delete this bundle?")) return;
    const formData = new FormData();
    formData.set("intent", "delete");
    submit(formData, { method: "post" });
  };

  const copyShortcode = async () => {
    try {
      await navigator.clipboard.writeText(shortcode);
      shopify.toast.show("Shortcode copied", { duration: 2000 });
    } catch {
      shopify.toast.show("Couldn't copy, please copy it manually", { isError: true });
    }
  };

  const discountTypeOptions = [
    { label: "Percentage off bundle total (%)", value: "PERCENTAGE" },
    { label: "Fixed amount off bundle total ($)", value: "FIXED_AMOUNT" },
    { label: "Fixed total bundle price ($)", value: "FIXED_PRICE" },
  ];

  // A fixed bundle price per tier would make the price drop as items are
  // removed between tiers, so tiers only support percentage / amount off.
  const tierDiscountTypeOptions = discountTypeOptions.filter((o) => o.value !== "FIXED_PRICE");

  const statusOptions = [
    { label: "Active", value: "ACTIVE" },
    { label: "Paused", value: "PAUSED" },
  ];

  const showWidgetOptions = [
    { label: "Show", value: "true" },
    { label: "Hide", value: "false" },
  ];

  return (
    <Page
      title={isTiered ? "Tiered mix & match bundle" : "Mix & match bundle"}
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
            <Banner tone="info">
              <p>
                Customers pick any products from the list below to build their own bundle.
                {isTiered
                  ? " The more items they pick, the bigger the discount."
                  : " The discount unlocks once they pick the minimum number of items."}{" "}
                The widget shows on the product pages of these products and anywhere you place the
                bundle shortcode. The discount is applied automatically at checkout.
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
                  helpText="Bundle name will be displayed in checkout."
                  autoComplete="off"
                />
                <TextField
                  label="Title"
                  value={title}
                  onChange={setTitle}
                  helpText="Title will be displayed in bundle widgets."
                  autoComplete="off"
                />
                <TextField
                  label="Description"
                  value={description}
                  onChange={setDescription}
                  helpText="Description will be displayed in bundle widgets under bundle title."
                  autoComplete="off"
                />
              </BlockStack>
            </Card>

            {/* Products pool */}
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <InlineStack gap="200" blockAlign="center">
                    <Icon source={ProductFilledIcon} tone="subdued" />
                    <Text as="h2" variant="headingMd">
                      Products customers can choose from
                    </Text>
                  </InlineStack>
                  <Button icon={PlusIcon} onClick={openProductPicker}>
                    Select products
                  </Button>
                </InlineStack>

                {showProductsWarning && (
                  <Banner tone="critical">
                    <p>{MIN_BUNDLE_PRODUCTS_MESSAGE}</p>
                  </Banner>
                )}

                {items.length === 0 ? (
                  <Text as="p" tone="subdued">
                    No products selected yet. Add at least two products customers can mix & match.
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
                            <Thumbnail source={item.image || ""} alt={item.title} size="small" />
                            <BlockStack gap="0">
                              <Text as="p" variant="bodyMd" fontWeight="semibold">
                                {item.title}
                              </Text>
                              <InlineStack gap="200">
                                <Text as="p" variant="bodySm" tone="subdued">
                                  From ${item.price.toFixed(2)}
                                </Text>
                                <Badge size="small">
                                  {item.variantIds?.length
                                    ? `${item.variantIds.length} variant(s)`
                                    : "All variants"}
                                </Badge>
                              </InlineStack>
                            </BlockStack>
                          </InlineStack>
                          <Button
                            variant="plain"
                            tone="critical"
                            icon={DeleteIcon}
                            accessibilityLabel={`Remove ${item.title}`}
                            onClick={() => removeItem(item.productId)}
                          />
                        </InlineStack>
                      </Box>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            </Card>

            {/* Selection rules */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Selection rules
                </Text>
                <InlineGrid columns={2} gap="400">
                  <TextField
                    label="Minimum items"
                    type="number"
                    min={1}
                    value={minItems}
                    onChange={setMinItems}
                    helpText="Customers must pick at least this many items to add the bundle to cart."
                    autoComplete="off"
                  />
                  <TextField
                    label="Maximum items"
                    type="number"
                    min={1}
                    value={maxItems}
                    onChange={setMaxItems}
                    placeholder="No limit"
                    helpText="Leave empty for no limit."
                    autoComplete="off"
                  />
                </InlineGrid>
                <Checkbox
                  label="Allow customers to pick the same product more than once"
                  checked={allowDuplicates}
                  onChange={setAllowDuplicates}
                />
              </BlockStack>
            </Card>

            {/* Bundle pricing */}
            {isTiered ? (
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <Text as="h2" variant="headingMd">
                      Discount tiers
                    </Text>
                    <Button icon={PlusIcon} onClick={addTier}>
                      Add tier
                    </Button>
                  </InlineStack>
                  <Text as="p" tone="subdued">
                    The highest tier the customer reaches is applied to the whole bundle.
                  </Text>
                  {tiers.map((tier) => (
                    <Box
                      key={tier.rowId}
                      padding="300"
                      borderWidth="025"
                      borderColor="border"
                      borderRadius="200"
                    >
                      <InlineStack gap="300" blockAlign="end" wrap={false}>
                        <Box minWidth="110px">
                          <TextField
                            label="Items"
                            type="number"
                            min={1}
                            value={tier.quantity}
                            onChange={(val) => updateTier(tier.rowId, "quantity", val)}
                            autoComplete="off"
                          />
                        </Box>
                        <div style={{ flex: 1 }}>
                          <Select
                            label="Discount"
                            options={tierDiscountTypeOptions}
                            value={tier.discountType}
                            onChange={(val) => updateTier(tier.rowId, "discountType", val)}
                          />
                        </div>
                        <Box minWidth="110px">
                          <TextField
                            label="Value"
                            type="number"
                            value={tier.discountValue}
                            onChange={(val) => updateTier(tier.rowId, "discountValue", val)}
                            suffix={tier.discountType === "PERCENTAGE" ? "%" : "$"}
                            autoComplete="off"
                          />
                        </Box>
                        <Button
                          variant="plain"
                          tone="critical"
                          icon={DeleteIcon}
                          accessibilityLabel="Remove tier"
                          onClick={() => removeTier(tier.rowId)}
                        />
                      </InlineStack>
                    </Box>
                  ))}
                </BlockStack>
              </Card>
            ) : (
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
                  {discountType === "FIXED_PRICE" && (
                    <Text as="p" tone="subdued">
                      Customers pay this price for exactly {minItems || "N"} items. Set minimum and
                      maximum items to the same number.
                    </Text>
                  )}
                </BlockStack>
              </Card>
            )}

            {/* Widget fields */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Widget fields
                </Text>
                <TextField
                  label="Progress text"
                  value={progressText}
                  onChange={setProgressText}
                  helpText="Shown until the bundle is complete. Use {{remaining}} for the number of items left."
                  autoComplete="off"
                />
                <TextField
                  label="Bundle complete text"
                  value={completeText}
                  onChange={setCompleteText}
                  helpText="Shown once the customer has picked enough items."
                  autoComplete="off"
                />
                <TextField
                  label="Total price template"
                  value={totalPriceTemplate}
                  onChange={setTotalPriceTemplate}
                  helpText="Use {{original_price}} and {{discounted_price}}."
                  autoComplete="off"
                />
                <TextField
                  label="Call to action button text"
                  value={ctaButtonText}
                  onChange={setCtaButtonText}
                  autoComplete="off"
                />
                <TextField
                  label="Text under call to action button"
                  value={textUnderCta}
                  onChange={setTextUnderCta}
                  autoComplete="off"
                />
              </BlockStack>
            </Card>

            {/* Cart & checkout display */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Cart &amp; checkout display
                </Text>
                <Checkbox
                  label="Show as one bundle line in cart and checkout"
                  helpText="The picked products are grouped under one bundle line with its own title and image, and listed as the bundle's items. When off, each product is shown as its own line."
                  checked={displayAsBundleLine}
                  onChange={setDisplayAsBundleLine}
                />
                {displayAsBundleLine && (
                  <BlockStack gap="300">
                    <Text as="p" variant="bodyMd" fontWeight="semibold">
                      Bundle image
                    </Text>
                    <InlineStack gap="400" blockAlign="center" wrap={false}>
                      <Thumbnail
                        source={bundleImageUrl || fallbackImage || ""}
                        alt="Bundle image"
                        size="large"
                      />
                      <div style={{ flex: 1 }}>
                        <BlockStack gap="200">
                          <div style={{ maxWidth: 260 }}>
                            <DropZone
                              accept="image/png,image/jpeg,image/gif,image/webp"
                              type="image"
                              allowMultiple={false}
                              disabled={isUploadingImage}
                              onDrop={uploadBundleImage}
                            >
                              {isUploadingImage ? (
                                <Box padding="400">
                                  <InlineStack gap="200" align="center" blockAlign="center">
                                    <Spinner size="small" />
                                    <Text as="span">Uploading…</Text>
                                  </InlineStack>
                                </Box>
                              ) : (
                                <DropZone.FileUpload actionTitle="Upload image" actionHint="PNG, JPG, GIF or WEBP, up to 5 MB" />
                              )}
                            </DropZone>
                          </div>
                          {bundleImageUrl ? (
                            <Button variant="plain" tone="critical" onClick={() => setBundleImageUrl("")}>
                              Remove image
                            </Button>
                          ) : (
                            <Text as="p" variant="bodySm" tone="subdued">
                              No image uploaded — the first product's image is used.
                            </Text>
                          )}
                        </BlockStack>
                      </div>
                    </InlineStack>
                    <Banner tone="info">
                      <p>
                        The app creates a hidden product named after this bundle to represent the
                        bundle line. Carts with subscription items keep showing products as separate
                        lines. Checkout always lists the bundle's items; to list them in your cart
                        page and cart drawer too, turn on the "Bundle cart display" app embed in your
                        theme editor (Online Store → Themes → Customize → App embeds).
                      </p>
                    </Banner>
                  </BlockStack>
                )}
              </BlockStack>
            </Card>

            {/* Placement — the shortcode needs the saved bundle's id */}
            {!isNew && (
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Bundle shortcode
                </Text>
                <Text as="p" tone="subdued">
                  Paste this shortcode into any page to show this bundle outside product pages.
                  Make sure the "Bundle shortcode" app embed is enabled in your theme.
                </Text>
                {!shortcodeAllowed && (
                  <Banner
                    tone="warning"
                    action={{ content: "Upgrade plan", url: "/app/billing" }}
                  >
                    <p>Bundle shortcode is available on the Advanced plan. The widget won't show on your store until you upgrade.</p>
                  </Banner>
                )}
                <InlineStack gap="200" blockAlign="center" wrap={false}>
                  <div style={{ flex: 1 }}>
                    <TextField
                      label="Shortcode"
                      labelHidden
                      value={shortcode}
                      readOnly
                      autoComplete="off"
                    />
                  </div>
                  <Button onClick={copyShortcode}>Copy</Button>
                </InlineStack>
              </BlockStack>
            </Card>
            )}

            {/* Bundle settings */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Bundle settings
                </Text>
                <TextField
                  label="Priority sequence"
                  type="number"
                  value={prioritySequence}
                  onChange={setPrioritySequence}
                  helpText="Bundler applies discount based on priority."
                  autoComplete="off"
                />
                <Divider />
                <InlineGrid columns={2} gap="400">
                  <Select
                    label="Bundle status"
                    options={statusOptions}
                    value={status}
                    onChange={setStatus}
                    helpText="Set the status to paused if you want to stop applying discounts."
                  />
                  <Select
                    label="Show bundle widget for this bundle"
                    options={showWidgetOptions}
                    value={String(showWidget)}
                    onChange={(val) => setShowWidget(val === "true")}
                    helpText="Hide bundle widget on product pages."
                  />
                </InlineGrid>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        {/* Widget Preview */}
        <Layout.Section variant="oneThird">
          <Box position="sticky" insetBlockStart="400">
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">
                  Widget preview
                </Text>
                <MixMatchWidgetPreview
                  bundleType={bundle.bundleType}
                  title={title}
                  description={description}
                  items={items}
                  minItems={parseInt(minItems, 10) || 0}
                  maxItems={maxItems ? parseInt(maxItems, 10) : null}
                  discountType={discountType}
                  discountValue={parseFloat(discountValue) || 0}
                  tiers={tiers.map((t) => ({
                    quantity: parseInt(t.quantity, 10) || 0,
                    discountType: t.discountType,
                    discountValue: parseFloat(t.discountValue) || 0,
                  }))}
                  progressText={progressText}
                  completeText={completeText}
                  ctaButtonText={ctaButtonText}
                  textUnderCta={textUnderCta}
                />
              </BlockStack>
            </Card>
          </Box>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
