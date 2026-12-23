import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useEffect, useMemo } from "react";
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
import { calcBundleTotal } from "../utils/bundlePricing";
import { useAppBridge } from "@shopify/app-bridge-react";
import { ClassicBundleWidgetPreview } from "../components/ClassicBundleWidgetPreview";
import { syncBundleConfigToDiscount, deleteShopifyDiscount } from "../utils/syncDiscount.server";
import { hasEnoughBundleProducts, MIN_BUNDLE_PRODUCTS_MESSAGE } from "../utils/bundleValidation";

// ──────────────────────────────────────────────
// LOADER
// ──────────────────────────────────────────────
export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const isNew = params.id === NEW_BUNDLE_ID;
  const saved = isNew ? null : await db.bundle.findFirst({
    where: { id: params.id, shop, bundleType: "CLASSIC_BUNDLE" },
    include: {
      classicBundleSettings: true,
      classicBundleItems: { orderBy: { sortOrder: "asc" } },
    },
  });

  // Not saved yet: the editor opens with starting values, nothing is stored.
  const bundle = isNew
    ? ((await newBundleDraft(
        shop,
        "CLASSIC_BUNDLE",
      )) as unknown as NonNullable<typeof saved>)
    : saved;

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  let itemsData: any[] = [];

  if (bundle.classicBundleItems.length > 0) {
    const gids = bundle.classicBundleItems.map(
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

    itemsData = bundle.classicBundleItems.map((item) => {
      const p = byId[item.productId];
      const liveVariant = p?.variants?.nodes?.[0];
      return {
        rowId: item.id,
        productId: item.productId,
        variantId: item.variantId || liveVariant?.id?.split("/").pop() || null,
        title: p?.title || item.title || "Unknown product",
        image: p?.featuredImage?.url || item.imageUrl || null,
        price: liveVariant?.price ? parseFloat(liveVariant.price) : item.price,
        quantity: item.quantity,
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

    await db.bundle.delete({ where: { id: params.id } });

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
      const nameRejected = await rejectBundleName(shop, data.name, params.id!);
      if (nameRejected) return nameRejected;

      // A bundle needs at least 2 products — reject before anything is written.
      if (!hasEnoughBundleProducts(data.items)) {
        return json({ success: false, error: MIN_BUNDLE_PRODUCTS_MESSAGE }, { status: 400 });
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
          showWidget: data.showWidget,
          prioritySequence: parseInt(data.prioritySequence) || 1,
        },
      });

      await db.classicBundleSettings.upsert({
        where: { bundleId: params.id! },
        create: {
          shop,
          bundleId: params.id!,
          description: data.description || null,
          totalPriceTemplate: data.totalPriceTemplate,
          ctaButtonText: data.ctaButtonText,
          textUnderCta: data.textUnderCta,
          discountType: data.discountType,
          discountValue: parseFloat(data.discountValue) || 0,
        },
        update: {
          description: data.description || null,
          totalPriceTemplate: data.totalPriceTemplate,
          ctaButtonText: data.ctaButtonText,
          textUnderCta: data.textUnderCta,
          discountType: data.discountType,
          discountValue: parseFloat(data.discountValue) || 0,
        },
      });

      await db.classicBundleItem.deleteMany({ where: { bundleId: params.id } });
      if (data.items?.length) {
        await db.classicBundleItem.createMany({
          data: data.items.map((item: any, idx: number) => ({
            shop,
            bundleId: params.id!,
            productId: item.productId,
            variantId: item.variantId || null,
            title: item.title || null,
            imageUrl: item.image || null,
            price: parseFloat(item.price) || 0,
            quantity: parseInt(item.quantity, 10) || 1,
            sortOrder: idx,
          })),
        });
      }

      try {
        await syncBundleConfigToDiscount(admin, shop);
      } catch (err) {
        console.error("[Bundler] Sync failed (function may not be deployed yet):", err);
      }

      return json({ success: true });
    } catch (err) {
      console.error("[ClassicBundleEdit] Save failed:", err);
      return json({ success: false, error: "Failed to save bundle. Please try again." }, { status: 500 });
    }
  }

  return json({ error: "Unknown intent" }, { status: 400 });
};

export const action = (args: ActionFunctionArgs) =>
  args.params.id === NEW_BUNDLE_ID
    ? createThenSave(args, ["CLASSIC_BUNDLE"], editAction)
    : editAction(args);

// ──────────────────────────────────────────────
// COMPONENT
// ──────────────────────────────────────────────
export default function ClassicBundleEdit() {
  const { bundle, itemsData } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    success?: boolean;
    error?: string;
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
    if (actionData.success) {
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
  const [description, setDescription] = useState(bundle.classicBundleSettings?.description || "");
  const [totalPriceTemplate, setTotalPriceTemplate] = useState(
    bundle.classicBundleSettings?.totalPriceTemplate || "Total: {original_price} {discounted_price}",
  );
  const [ctaButtonText, setCtaButtonText] = useState(
    bundle.classicBundleSettings?.ctaButtonText || "Add to cart",
  );
  const [textUnderCta, setTextUnderCta] = useState(
    bundle.classicBundleSettings?.textUnderCta || "Discounts will be applied at checkout.",
  );
  const [discountType, setDiscountType] = useState(bundle.classicBundleSettings?.discountType || "PERCENTAGE");
  const [discountValue, setDiscountValue] = useState(
    String(bundle.classicBundleSettings?.discountValue ?? 0),
  );
  const [items, setItems] = useState<any[]>(itemsData);
  // Shown after a save attempt with too few products; hides once 2+ are selected.
  const [triedSaveWithTooFew, setTriedSaveWithTooFew] = useState(false);
  const showProductsWarning = triedSaveWithTooFew && !hasEnoughBundleProducts(items);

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
              quantity: 1,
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
    () =>
      calcBundleTotal(
        items.map((i) => ({ price: i.price, defaultQuantity: i.quantity })),
        discountType,
        parseFloat(discountValue) || 0,
      ),
    [items, discountType, discountValue],
  );

  const handleSave = () => {
    if (!hasEnoughBundleProducts(items)) {
      setTriedSaveWithTooFew(true);
      shopify.toast.show(MIN_BUNDLE_PRODUCTS_MESSAGE, { isError: true, duration: 4000 });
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
        showWidget,
        prioritySequence,
        description,
        totalPriceTemplate,
        ctaButtonText,
        textUnderCta,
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

  const showWidgetOptions = [
    { label: "Show", value: "true" },
    { label: "Hide", value: "false" },
  ];

  return (
    <Page
      title="Bundle"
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
                Use this bundle if you can't use the standalone bundle, for example, to combine
                the bundle with subscriptions. Bundle widget will be displayed at the end of
                product pages of products in the bundle. The discount will be automatically
                applied at checkout.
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

            {/* Widget fields */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Widget fields
                </Text>
                <TextField
                  label="Total price template"
                  value={totalPriceTemplate}
                  onChange={setTotalPriceTemplate}
                  helpText="Customize the default price template above the call to action button."
                  autoComplete="off"
                />
                <TextField
                  label="Call to action button text"
                  value={ctaButtonText}
                  onChange={setCtaButtonText}
                  helpText="Text displayed in add to cart button in the bundle."
                  autoComplete="off"
                />
                <TextField
                  label="Text under call to action button"
                  value={textUnderCta}
                  onChange={setTextUnderCta}
                  helpText="Displayed under the add to cart button."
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
                    <p>{MIN_BUNDLE_PRODUCTS_MESSAGE}</p>
                  </Banner>
                )}

                {items.length === 0 ? (
                  <Text as="p" tone="subdued">
                    No products selected yet. Add at least two products to build a bundle.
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
                                value={String(item.quantity)}
                                onChange={(val) =>
                                  updateItem(item.productId, "quantity", parseInt(val, 10) || 1)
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

            {/* Bundle pricing */}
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
                <ClassicBundleWidgetPreview
                  title={title}
                  description={description}
                  items={items}
                  discountType={discountType}
                  discountValue={parseFloat(discountValue) || 0}
                  totalPriceTemplate={totalPriceTemplate}
                  ctaButtonText={ctaButtonText}
                  textUnderCta={textUnderCta}
                />
                  <Button icon={PlusIcon} onClick={openProductPicker}>
                    Select products
                  </Button>
              </BlockStack>
            </Card>
          </Box>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
