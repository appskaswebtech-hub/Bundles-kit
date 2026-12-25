import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useEffect, useMemo } from "react";
import {
  Page,
  Text,
  Badge,
  BlockStack,
  Button,
  TextField,
  Select,
  Banner,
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
import { calcBundleTotal } from "../utils/bundlePricing";
import { formatMoney } from "../utils/currency";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { atLeastOne, cleanDecimal, cleanWhole, discountError, missingDiscountError } from "../utils/numberField";
import { HelpTip } from "../components/HelpTip";
import { AddToThemeCard } from "../components/AddToThemeCard";
import { useAppBridge } from "@shopify/app-bridge-react";
import { EDITOR_ICONS, EditorFold, EditorIcon, editorCss } from "../components/BundleEditorUI";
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

      const valueError =
        discountError(data.discountType, data.discountValue) ??
        missingDiscountError(data.discountType, data.discountValue);
      if (valueError) return json({ success: false, error: valueError }, { status: 400 });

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
          prioritySequence: atLeastOne(data.prioritySequence),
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
            quantity: atLeastOne(item.quantity),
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
  const { bundle, itemsData, shopCurrency } = useLoaderData<typeof loader>();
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

  // Empty or 0 is only pointed out after a save attempt, not while filling in the page.
  const [triedSave, setTriedSave] = useState(false);
  const missingDiscount = missingDiscountError(discountType, discountValue);
  const valueError =
    discountError(discountType, discountValue) ?? (triedSave ? missingDiscount : undefined);

  const handleSave = () => {
    setTriedSave(true);
    if (!hasEnoughBundleProducts(items)) {
      setTriedSaveWithTooFew(true);
      shopify.toast.show(MIN_BUNDLE_PRODUCTS_MESSAGE, { isError: true, duration: 4000 });
      document.getElementById("products-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const problem = valueError ?? missingDiscount;
    if (problem) {
      shopify.toast.show(problem, { isError: true, duration: 4000 });
      document.getElementById("offer-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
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
    { label: "% off the total", value: "PERCENTAGE" },
    { label: "$ off the total", value: "FIXED_AMOUNT" },
    { label: "$ for the whole bundle", value: "FIXED_PRICE" },
  ];

  const statusOptions = [
    { label: "Active", value: "ACTIVE" },
    { label: "Paused", value: "PAUSED" },
  ];

  const showWidgetOptions = [
    { label: "Show", value: "true" },
    { label: "Hide", value: "false" },
  ];

  const savings = subtotal - final;
  // Only a hint: product prices can change, so saving stays possible.
  const amount = parseFloat(discountValue) || 0;
  const priceHint =
    subtotal <= 0 || amount < subtotal
      ? null
      : discountType === "FIXED_PRICE"
        ? `These products cost ${formatMoney(subtotal, shopCurrency)} together, so this price gives no discount.`
        : discountType === "FIXED_AMOUNT"
          ? `These products cost ${formatMoney(subtotal, shopCurrency)} together, so the bundle would be free.`
          : null;

  return (
    <Page
      title={isNew ? "New classic bundle" : bundle.name}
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
      <style dangerouslySetInnerHTML={{ __html: editorCss }} />
      <div className="be">
        <BlockStack gap="400">
          <div className="be-card be-card--pad">
            <div className="be-two">
              <TextField
                label="Bundle name"
                value={name}
                error={getNameFieldError(actionData, name)}
                onChange={setName}
                helpText="Shown at checkout"
                autoComplete="off"
              />
              <TextField
                label="Title"
                value={title}
                onChange={setTitle}
                helpText="Shown above the bundle"
                autoComplete="off"
              />
            </div>
          </div>

          <div className="be-card be-card--pad" id="products-section">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.box} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Products in this bundle<HelpTip text="Customers get the discount when they buy all of these products together." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">Customers buy these together</Text>
              </div>
              <Button icon={PlusIcon} onClick={openProductPicker}>Select products</Button>
            </div>

            {showProductsWarning && (
              <Banner tone="critical">
                <p>{MIN_BUNDLE_PRODUCTS_MESSAGE}</p>
              </Banner>
            )}

            {items.length === 0 && (
              <Text as="p" tone="subdued">
                No products selected yet. Add at least two products to build a bundle.
              </Text>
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
                    value={String(item.quantity)}
                    onChange={(val) =>
                      updateItem(item.productId, "quantity", atLeastOne(cleanWhole(val)))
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

          <div className="be-card be-card--pad" id="offer-section">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.tag} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Bundle discount<HelpTip text="The discount is taken off the price of all the products together. For example, $100 of products with 10% off costs $90." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">Applied automatically at checkout</Text>
              </div>
            </div>
            <div className="be-sentence">
              <span>Buy all together, {discountType === "FIXED_PRICE" ? "pay" : "get"}</span>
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
              id="text"
              icon={EDITOR_ICONS.text}
              help="Change the words customers see in the bundle box on your product page."
              title="Widget text"
              summary="Description, total price, button and note under the button"
            >
              <BlockStack gap="400">
                <TextField
                  label="Description"
                  value={description}
                  onChange={setDescription}
                  helpText="Shown under the title."
                  autoComplete="off"
                />
                <TextField
                  label="Total price template"
                  value={totalPriceTemplate}
                  onChange={setTotalPriceTemplate}
                  helpText="Customize the default price template above the button."
                  autoComplete="off"
                />
                <div className="be-two">
                  <TextField
                    label="Button text"
                    value={ctaButtonText}
                    onChange={setCtaButtonText}
                    helpText="Text of the add to cart button."
                    autoComplete="off"
                  />
                  <TextField
                    label="Text under the button"
                    value={textUnderCta}
                    onChange={setTextUnderCta}
                    autoComplete="off"
                  />
                </div>
              </BlockStack>
            </EditorFold>

            <EditorFold
              id="display"
              icon={EDITOR_ICONS.eye}
              help="Paused bundles give no discount and are not shown in your store. If more than one bundle is for the same product, the lowest priority number comes first."
              title="Status and display"
              summary={`${status === "ACTIVE" ? "Active" : "Paused"}, ${
                showWidget ? "shown on product pages" : "hidden on product pages"
              }, priority ${prioritySequence || 1}`}
            >
              <div className="be-three">
                <Select
                  label="Bundle status"
                  options={statusOptions}
                  value={status}
                  onChange={setStatus}
                  helpText="Pause it to stop applying discounts."
                />
                <Select
                  label="Widget on product pages"
                  options={showWidgetOptions}
                  value={String(showWidget)}
                  onChange={(val) => setShowWidget(val === "true")}
                  helpText="Shown on the pages of the products in this bundle."
                />
                <TextField
                  label="Priority sequence"
                  type="number"
                  value={prioritySequence}
                  min={1}
                  onChange={(val) => setPrioritySequence(cleanWhole(val))}
                  helpText="The lowest number is shown first."
                  autoComplete="off"
                />
              </div>
            </EditorFold>
          </div>
        </BlockStack>

        <div className="be-side">
          <ClassicBundleWidgetPreview
            title={title}
            description={description}
            items={items}
            discountType={discountType}
            discountValue={parseFloat(discountValue) || 0}
            ctaButtonText={ctaButtonText}
            textUnderCta={textUnderCta}
            currency={shopCurrency}
          />
          {!isNew && <AddToThemeCard bundleType={bundle.bundleType} />}
        </div>
      </div>
    </Page>
  );
}
