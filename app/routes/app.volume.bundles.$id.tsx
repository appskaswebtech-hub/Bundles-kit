/**
 * PHASE 3 UPDATE: app/routes/app.bundles.$id.tsx
 *
 * Add this import at the top of your existing file:
 */
// import { syncBundleConfigToDiscount } from "../utils/syncDiscount.server";

/**
 * Then update the ACTION function.
 * Replace your existing action with this one.
 * The only changes are:
 *   1. We get `admin` from authenticate.admin()
 *   2. We call syncBundleConfigToDiscount() after save and delete
 */

import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useCallback, useEffect } from "react";
import {
  Page,
  Text,
  BlockStack,
  InlineStack,
  Badge,
  Button,
  TextField,
  Select,
  Checkbox,
  RadioButton,
  Thumbnail,
  InlineError,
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
import { discountValueField } from "../utils/discountField";
import { firstQuantityBreakError, lastQuantity, offersError, productsError, quantityBreakError, quantityRangeError, repeatedQuantityError } from "../utils/quantityRange";
import { atLeastOne, cleanDecimal, cleanWhole, discountError } from "../utils/numberField";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { EDITOR_ICONS, EditorFold, EditorIcon, editorCss } from "../components/BundleEditorUI";
import { WidgetPreviewVolume } from "../components/WidgetPreviewVolume";
import { syncBundleConfigToDiscount } from "../utils/syncDiscount.server";
import { checkAppAccess } from "../utils/checkAccess.server";
import { handleSaveShortcode, canUseShortcode } from "../utils/shortcode.server";
import { BundleShortcodeCard } from "../components/BundleShortcodeCard";




// ---------------------

import { HelpTip } from "../components/HelpTip";
import { AddToThemeCard } from "../components/AddToThemeCard";
import { useAppBridge } from "@shopify/app-bridge-react";

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;

  // Current plan — used only to gate the "Bundle shortcode" card
  const { activePlan } = await checkAppAccess(admin, billing);

  const isNew = params.id === NEW_BUNDLE_ID;
  const saved = isNew ? null : await db.bundle.findFirst({
    where: { id: params.id, shop },
    include: {
      quantityBreaks: { orderBy: { sortOrder: "asc" } },
      discountCombination: true,
      widgetSettings: true,
    },
  });

  // Not saved yet: the editor opens with starting values, nothing is stored.
  const bundle = isNew
    ? ((await newBundleDraft(
        shop,
        "VOLUME_DISCOUNT",
      )) as unknown as NonNullable<typeof saved>)
    : saved;

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  // ── Agar specific products hain toh Shopify se fetch karo ──
  let selectedProductsData: any[] = [];

  if (
    bundle.productSelectionType === "SPECIFIC_PRODUCTS" &&
    bundle.selectedProductIds
  ) {
    const ids = JSON.parse(bundle.selectedProductIds);

    if (ids.length > 0) {
      // GID format mein convert karo
      const gids = ids.map((id: string) => `gid://shopify/Product/${id}`);

      // Shopify GraphQL se product data fetch karo
      const response = await admin.graphql(`
        query getProducts($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product {
              id
              title
              featuredImage {
                url
              }
              priceRangeV2 {
                minVariantPrice {
                  amount
                }
              }
            }
          }
        }
      `, {
        variables: { ids: gids },
      });

      const responseJson = await response.json();
      const nodes = responseJson.data?.nodes || [];

      // Clean format mein convert karo
      selectedProductsData = nodes
        .filter(Boolean)
        .map((p: any) => ({
          id: p.id.split("/").pop(), // numeric ID
          title: p.title,
          image: p.featuredImage?.url || null,
          price: Number(p.priceRangeV2?.minVariantPrice?.amount) || 0,
        }));
    }
  }

  const shortcodeAllowed = await canUseShortcode(activePlan, shop);

  const shopCurrency = await getShopCurrency(admin, shop);

  return json({ bundle, shop, selectedProductsData, shortcodeAllowed, shopCurrency });
};
// ----------------------

// ──────────────────────────────────────────────
// ACTION — NOW SYNCS TO SHOPIFY FUNCTION
// ──────────────────────────────────────────────
const editAction = async ({ params, request }: ActionFunctionArgs): Promise<Response> => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  // SAVE SHORTCODE PRODUCT (Advanced plan only — checked inside the helper)
  if (intent === "saveShortcode") {
    return handleSaveShortcode({ admin, billing, shop, bundleId: params.id!, formData });
  }

  // DELETE BUNDLE
  if (intent === "delete") {
    const deleteError = await bundleDeleteError(params.id!);
    if (deleteError) return json({ success: false, error: deleteError }, { status: 409 });

    await db.bundle.delete({ where: { id: params.id } });
    // Sync config to discount function after delete
    try {
      await syncBundleConfigToDiscount(admin, shop);
    } catch (err) {
      console.error("[Bundler] Sync failed (function may not be deployed yet):", err);
    }
    return redirect("/app/bundles");
  }

  // SAVE BUNDLE
  if (intent === "save") {
    const data = JSON.parse(formData.get("data") as string);
    const nameRejected = await rejectBundleName(shop, data.name, params.id!);
    if (nameRejected) return nameRejected;
    const breakError =
      firstQuantityBreakError(data.quantityBreaks) ??
      offersError(data.quantityBreaks, "discount") ??
      productsError(data.productSelectionType, data.selectedProductIds);
    if (breakError) return json({ success: false, error: breakError }, { status: 400 });
    if (data.status === "ACTIVE") {
      const limitError = await activationLimitError(shop, [params.id!]);
      if (limitError) return json({ success: false, error: limitError }, { status: 403 });
    }

    // Update bundle
    await db.bundle.update({
      where: { id: params.id },
      data: {
        name: data.name.trim(),
        title: data.title,
        status: data.status,
        showWidget: data.showWidget,
        prioritySequence: atLeastOne(data.prioritySequence),
        productSelectionType: data.productSelectionType,
        selectedProductIds: data.selectedProductIds || null,
        applyOnSubscriptions: data.applyOnSubscriptions,
        numberOfRenewals: data.numberOfRenewals,
      },
    });

    // Replace quantity breaks
    await db.quantityBreak.deleteMany({ where: { bundleId: params.id } });
    if (data.quantityBreaks?.length) {
      await db.quantityBreak.createMany({
        data: data.quantityBreaks.map((qb: any, idx: number) => ({
          shop,
          bundleId: params.id!,
          type: qb.type,
          quantity: parseInt(qb.quantity),
          maxQuantity: qb.maxQuantity ? parseInt(qb.maxQuantity) : null,
          discountType: qb.discountType,
          discountValue: parseFloat(qb.discountValue) || 0,
          savingsText: qb.savingsText || "",
          description: qb.description || "",
          freeShipping: qb.freeShipping || false,
          sortOrder: idx,
        })),
      });
    }

    // Upsert discount combination
    await db.discountCombination.upsert({
      where: { bundleId: params.id! },
      create: {
        shop,
        bundleId: params.id!,
        productDiscounts: data.discountCombination?.productDiscounts ?? true,
        orderDiscounts: data.discountCombination?.orderDiscounts ?? true,
        shippingDiscounts: data.discountCombination?.shippingDiscounts ?? true,
      },
      update: {
        productDiscounts: data.discountCombination?.productDiscounts ?? true,
        orderDiscounts: data.discountCombination?.orderDiscounts ?? true,
        shippingDiscounts: data.discountCombination?.shippingDiscounts ?? true,
      },
    });

    // Sync config to discount function after save
    try {
      await syncBundleConfigToDiscount(admin, shop);
    } catch (err) {
      console.error("[Bundler] Sync failed (function may not be deployed yet):", err);
    }

    return json({ success: true });
  }

  // ADD QUANTITY BREAK
  if (intent === "addBreak") {
    const count = await db.quantityBreak.count({ where: { bundleId: params.id } });
    await db.quantityBreak.create({
      data: {
        shop,
        bundleId: params.id!,
        type: "FIXED_QUANTITY",
        quantity: count + 1,
        discountType: "PERCENTAGE",
        discountValue: (count + 1) * 5,
        savingsText: "Save {{discount_value}}{{discount_unit}}",
        description: "Buy {{quantity}} and get a discount!",
        sortOrder: count,
      },
    });
    return json({ success: true });
  }

  // REMOVE QUANTITY BREAK
  if (intent === "removeBreak") {
    const breakId = formData.get("breakId") as string;
    await db.quantityBreak.delete({ where: { id: breakId } });
    return json({ success: true });
  }

  return json({ error: "Unknown intent" }, { status: 400 });
};

export const action = (args: ActionFunctionArgs) =>
  args.params.id === NEW_BUNDLE_ID
    ? createThenSave(args, ["VOLUME_DISCOUNT"], editAction)
    : editAction(args);



// ──────────────────────────────────────────────
// DEFAULT QUANTITY BREAK
// ──────────────────────────────────────────────
const defaultBreak = () => ({
  id: crypto.randomUUID(),
  type: "FIXED_QUANTITY",
  quantity: 1,
  maxQuantity: null as number | null,
  discountType: "PERCENTAGE",
  discountValue: 0,
  savingsText: "Save {{discount_value}}{{discount_unit}}",
  description: "Buy {{quantity}} and get a discount!",
  freeShipping: false,
});

// ──────────────────────────────────────────────
// COMPONENT (unchanged from Phase 1)
// ──────────────────────────────────────────────
export default function BundleEdit() {
  const { bundle, selectedProductsData, shortcodeAllowed, shopCurrency } = useLoaderData<typeof loader>();
  const backAction = useBundleBackAction();
  const isNew = bundle.id === NEW_BUNDLE_ID;
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";
  
// ------------------------------------
const shopify = useAppBridge();

const actionData = useActionData<{
  success?: boolean;
  error?: string;
  createdPath?: string;
  nameError?: { name: string; message: string };
}>();
useOpenCreatedBundle(actionData);
useEffect(() => {
  if (actionData?.success) {
    shopify.toast.show("Bundle saved successfully!", { duration: 3000 });
  } else if (actionData?.error) {
    shopify.toast.show(actionData.error, { isError: true, duration: 6000 });
  }
}, [actionData]);

// Sirf IDs store karta hai (DB ke liye)
const [selectedProductIds, setSelectedProductIds] = useState<string[]>(
  bundle.selectedProductIds ? JSON.parse(bundle.selectedProductIds) : []
);

// Full product objects store karta hai (UI display ke liye)
const [selectedProducts, setSelectedProducts] = useState<any[]>(
  selectedProductsData  // ← Shopify API se aaya hua data
);

// ---------------------------
const openProductPicker = async () => {
  try {
    const selected = await shopify.resourcePicker({
      type: "product",
      multiple: true,
      // ✅ Pehle se selected products picker mein checked dikhenge
      selectionIds: selectedProductIds.map((id: string) => ({ 
        id: `gid://shopify/Product/${id}` // GID format mein bhejo
      })),
    });

    if (selected && selected.length > 0) {
      // Numeric IDs save karo DB ke liye
      const ids = selected.map((p: any) => p.id.split("/").pop());
      setSelectedProductIds(ids);

      // Full product objects save karo UI ke liye
      const products = selected.map((p: any) => ({
        id: p.id.split("/").pop(),
        title: p.title,
        image: p.images?.[0]?.originalSrc || null,
        price: Math.min(...(p.variants ?? []).map((v: any) => Number(v.price) || Infinity)),
      }));
      setSelectedProducts(products);
    }
  } catch (err) {
    console.error("Picker error:", err);
  }
};

const removeProduct = (id: string) => {
  setSelectedProductIds((prev) => prev.filter((pid) => pid !== id));
  setSelectedProducts((prev) => prev.filter((p) => p.id !== id));
};
// ---------------------------
// ------------------------------------
  // ─── Form State ───
  const [name, setName] = useState(bundle.name);
  const [title, setTitle] = useState(bundle.title);
  // Older bundles may still be saved as DRAFT: show them as Paused.
  const [status, setStatus] = useState(bundle.status === "ACTIVE" ? "ACTIVE" : "PAUSED");
  const [showWidget, setShowWidget] = useState(bundle.showWidget);
  const [prioritySequence, setPrioritySequence] = useState(String(bundle.prioritySequence));
  const [productSelectionType, setProductSelectionType] = useState(bundle.productSelectionType);
  const [applyOnSubscriptions, setApplyOnSubscriptions] = useState(bundle.applyOnSubscriptions);
  const [numberOfRenewals, setNumberOfRenewals] = useState(bundle.numberOfRenewals);

  const [quantityBreaks, setQuantityBreaks] = useState(
    bundle.quantityBreaks.map((qb: any) => ({
      id: qb.id,
      type: qb.type,
      quantity: qb.quantity,
      maxQuantity: qb.maxQuantity,
      discountType: qb.discountType,
      discountValue: qb.discountValue,
      savingsText: qb.savingsText,
      description: qb.description,
      freeShipping: qb.freeShipping,
    }))
  );

  const [productDiscounts, setProductDiscounts] = useState(
    bundle.discountCombination?.productDiscounts ?? true
  );
  const [orderDiscounts, setOrderDiscounts] = useState(
    bundle.discountCombination?.orderDiscounts ?? true
  );
  const [shippingDiscounts, setShippingDiscounts] = useState(
    bundle.discountCombination?.shippingDiscounts ?? true
  );

  const updateBreak = useCallback(
    (index: number, field: string, value: any) => {
      setQuantityBreaks((prev: any[]) =>
        prev.map((qb: any, i: number) => (i === index ? { ...qb, [field]: value } : qb))
      );
    },
    []
  );

  const addBreak = useCallback(() => {
    setQuantityBreaks((prev: any[]) => {
      const nextQty = prev.length > 0 ? Math.max(...prev.map(lastQuantity)) + 1 : 1;
      const nextDiscount = prev.length > 0 ? prev.length * 5 : 0;
      return [
        ...prev,
        { ...defaultBreak(), quantity: nextQty, discountValue: nextDiscount },
      ];
    });
  }, []);

  const removeBreak = useCallback((index: number) => {
    setQuantityBreaks((prev: any[]) => prev.filter((_: any, i: number) => i !== index));
  }, []);

  // The server checks the same rules again when saving.
  const [saveAttempts, setSaveAttempts] = useState(0);
  const offerProblem = offersError(quantityBreaks, "discount");
  const productProblem = productsError(productSelectionType, selectedProductIds);

  const handleSave = () => {
    const lineProblem = firstQuantityBreakError(quantityBreaks);
    const problem = lineProblem ?? offerProblem ?? productProblem;
    if (problem) {
      setSaveAttempts((n) => n + 1);
      shopify.toast.show(problem, { isError: true, duration: 4000 });
      document
        .getElementById(lineProblem || offerProblem ? "offer-section" : "products-section")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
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
        productSelectionType,
        selectedProductIds: JSON.stringify(selectedProductIds),
        applyOnSubscriptions,
        numberOfRenewals,
        quantityBreaks,
        discountCombination: { productDiscounts, orderDiscounts, shippingDiscounts },
      })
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
    { label: "% off", value: "PERCENTAGE" },
    { label: "$ off total", value: "FIXED_AMOUNT" },
    { label: "$ per item", value: "FIXED_PRICE" },
  ];

  const breakTypeOptions = [
    { label: "Fixed quantity", value: "FIXED_QUANTITY" },
    { label: "Quantity range", value: "QUANTITY_RANGE" },
  ];

  const statusOptions = [
    { label: "Active", value: "ACTIVE" },
    { label: "Paused", value: "PAUSED" },
  ];

  const showWidgetOptions = [
    { label: "Show", value: "true" },
    { label: "Hide", value: "false" },
  ];

  const renewalOptions = [
    { label: "Unlimited", value: "Unlimited" },
    { label: "1", value: "1" },
    { label: "2", value: "2" },
    { label: "3", value: "3" },
    { label: "5", value: "5" },
    { label: "10", value: "10" },
  ];

  const isSpecific = productSelectionType === "SPECIFIC_PRODUCTS";
  const [editingBreak, setEditingBreak] = useState<number | null>(null);

  // Prices in the preview: the first selected product, or an example price.
  const pricedProduct = isSpecific
    ? selectedProducts.find((p: any) => p.price > 0 && Number.isFinite(p.price))
    : undefined;

  const productsSummary = !isSpecific
    ? "All products in the shop"
    : selectedProductIds.length === 0
      ? "No products selected yet"
      : selectedProductIds.length === 1
        ? `1 product: ${selectedProducts[0]?.title ?? ""}`
        : `${selectedProductIds.length} products`;
  const combined = [
    productDiscounts && "product",
    orderDiscounts && "order",
    shippingDiscounts && "shipping",
  ].filter(Boolean);

  return (
    <Page
      title={isNew ? "New volume discount" : bundle.name}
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
                helpText="Shown above the discounts"
                autoComplete="off"
              />
            </div>
          </div>

          <div className="be-card be-card--pad" id="offer-section">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.tag} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Volume discounts<HelpTip text="Each line is one discount. For example, buy 3 and get 15% off. It applies automatically when the customer buys enough." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  The more customers buy, the more they save
                </Text>
              </div>
              <Button icon={PlusIcon} onClick={addBreak}>Add discount</Button>
            </div>

            {quantityBreaks.map((qb: any, idx: number) => {
              const isEditing = editingBreak === idx;
              const breakError = quantityBreakError(qb) ?? repeatedQuantityError(quantityBreaks, idx);
              const valueField = discountValueField(qb.discountType, qb.discountValue, qb.quantity);

              return (
                <div className="be-offer" key={qb.id || idx}>
                  <div className="be-offer__main">
                    <span>Buy</span>
                    <div className="be-w-num">
                      <TextField
                        label="Quantity"
                        labelHidden
                        type="number"
                        value={String(qb.quantity)}
                        onChange={(val) => updateBreak(idx, "quantity", Number(cleanWhole(val)))}
                        error={!(qb.quantity >= 1)}
                        min={1}
                        autoComplete="off"
                      />
                    </div>
                    {qb.type === "QUANTITY_RANGE" && (
                      <>
                        <span>to</span>
                        <div className="be-w-num">
                          <TextField
                            label="Max quantity"
                            labelHidden
                            type="number"
                            value={String(qb.maxQuantity || "")}
                            min={1}
                            error={Boolean(quantityRangeError(qb))}
                            onChange={(val) =>
                              updateBreak(idx, "maxQuantity", Number(cleanWhole(val)) || null)
                            }
                            autoComplete="off"
                          />
                        </div>
                      </>
                    )}
                    <span>{qb.discountType === "FIXED_PRICE" ? "pay" : "get"}</span>
                    <div className="be-w-val">
                      <TextField
                        label={valueField.label}
                        labelHidden
                        type="number"
                        value={String(qb.discountValue)}
                        onChange={(val) => updateBreak(idx, "discountValue", parseFloat(cleanDecimal(val)) || 0)}
                        min={0}
                        max={qb.discountType === "PERCENTAGE" ? 100 : undefined}
                        error={Boolean(discountError(qb.discountType, qb.discountValue))}
                        autoComplete="off"
                      />
                    </div>
                    <div className="be-w-type">
                      <Select
                        label="Discount"
                        labelHidden
                        options={discountTypeOptions}
                        value={qb.discountType}
                        onChange={(val) => updateBreak(idx, "discountType", val)}
                      />
                    </div>

                    <div className="be-offer__end">
                      <Button
                        variant="plain"
                        ariaExpanded={isEditing}
                        accessibilityLabel={`${isEditing ? "Close" : "Edit"} discount ${idx + 1}`}
                        onClick={() => setEditingBreak(isEditing ? null : idx)}
                      >
                        {isEditing ? "Close" : "Edit"}
                      </Button>
                      {idx === 0 ? (
                        <span className="be-offer__gap" />
                      ) : (
                        <Button
                          variant="tertiary"
                          icon={DeleteIcon}
                          accessibilityLabel={`Remove discount ${idx + 1}`}
                          onClick={() => {
                            setEditingBreak(null);
                            removeBreak(idx);
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {breakError && (
                    <div className="be-offer__note">
                      <Text as="p" variant="bodySm" tone="critical">{breakError}</Text>
                    </div>
                  )}
                  {valueField.helpText && (
                    <div className="be-offer__note">
                      <Text as="p" variant="bodySm" tone="subdued">{valueField.helpText}</Text>
                    </div>
                  )}

                  {isEditing && (
                    <div className="be-offer__edit">
                      <div className="be-two">
                        <Select
                          label="Type"
                          options={breakTypeOptions}
                          value={qb.type}
                          onChange={(val) => updateBreak(idx, "type", val)}
                          helpText="Choose a range for discounts like “Buy 4 to 10”."
                        />
                      </div>
                      <div className="be-two">
                        <TextField
                          label="Savings text"
                          value={qb.savingsText}
                          onChange={(val) => updateBreak(idx, "savingsText", val)}
                          helpText="You can use {{discount_value}} and {{discount_unit}}."
                          autoComplete="off"
                        />
                        <TextField
                          label="Description"
                          value={qb.description}
                          onChange={(val) => updateBreak(idx, "description", val)}
                          helpText="You can use {{quantity}}, {{min_value}} and {{max_quantity}}."
                          autoComplete="off"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {saveAttempts > 0 && offerProblem && (
              <div style={{ marginTop: 12 }} role="alert">
                <InlineError message={offerProblem} fieldID="offer-section" />
              </div>
            )}
          </div>

          <div className="be-card" id="products-section">
            <EditorFold
              id="products"
              icon={EDITOR_ICONS.box}
              help="Choose which products get this discount."
              title="Products"
              summary={productsSummary}
              defaultOpen={isSpecific && selectedProductIds.length === 0}
              openSignal={productProblem ? saveAttempts : 0}
            >
              <BlockStack gap="300">
                <InlineStack gap="500">
                  <RadioButton
                    label="Specific products"
                    id="specific"
                    checked={isSpecific}
                    onChange={() => setProductSelectionType("SPECIFIC_PRODUCTS")}
                  />
                  <RadioButton
                    label="All products in the shop"
                    id="all"
                    checked={!isSpecific}
                    onChange={() => setProductSelectionType("ALL_PRODUCTS")}
                  />
                </InlineStack>

                {isSpecific && (
                  <>
                    {selectedProducts.length > 0 && (
                      <div>
                        {selectedProducts.map((product: any) => (
                          <div className="be-item" key={product.id}>
                            <Thumbnail
                              source={product.image || ImageIcon}
                              alt={product.title}
                              size="small"
                            />
                            <div className="be-head__text">
                              <Text as="p">{product.title}</Text>
                            </div>
                            <Button
                              variant="tertiary"
                              icon={DeleteIcon}
                              accessibilityLabel={`Remove ${product.title}`}
                              onClick={() => removeProduct(product.id)}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    <InlineStack>
                      <Button onClick={openProductPicker}>Select products</Button>
                    </InlineStack>
                    {saveAttempts > 0 && productProblem && (
                      <div role="alert">
                        <InlineError message={productProblem} fieldID="products-section" />
                      </div>
                    )}
                  </>
                )}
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
                  helpText="Hiding it doesn't stop the discounts."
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

            <EditorFold
              id="combinations"
              icon={EDITOR_ICONS.layers}
              help="Choose which other discounts a customer can use together with this one. For example, a free shipping code."
              title="Discount combinations"
              summary={
                combined.length > 0
                  ? `Works with ${combined.join(", ").replace(/, ([^,]*)$/, " and $1")} discounts`
                  : "Doesn't work with other discounts"
              }
            >
              <BlockStack gap="200">
                <Checkbox
                  label="Product discounts"
                  checked={productDiscounts}
                  onChange={setProductDiscounts}
                />
                <Checkbox
                  label="Order discounts"
                  checked={orderDiscounts}
                  onChange={setOrderDiscounts}
                />
                <Checkbox
                  label="Shipping discounts"
                  checked={shippingDiscounts}
                  onChange={setShippingDiscounts}
                />
              </BlockStack>
            </EditorFold>

            <EditorFold
              id="subscriptions"
              icon={EDITOR_ICONS.repeat}
              help="Turn this on if the discount should also work when customers buy with a subscription or a pre-order."
              title="Subscriptions and pre-orders"
              summary={applyOnSubscriptions ? `On, renewals: ${numberOfRenewals}` : "Off"}
            >
              <BlockStack gap="400">
                <Checkbox
                  label="Apply on subscriptions and pre-orders"
                  checked={applyOnSubscriptions}
                  onChange={setApplyOnSubscriptions}
                  helpText="Turn this on if you want this bundle to work with subscriptions and pre-orders."
                />
                {applyOnSubscriptions && (
                  <Select
                    label="Number of renewals"
                    options={renewalOptions}
                    value={numberOfRenewals}
                    onChange={setNumberOfRenewals}
                    helpText="Set the number of subscription renewals your bundle discount should apply to."
                  />
                )}
              </BlockStack>
            </EditorFold>

            {!isNew && (
              <EditorFold
                id="shortcode"
                icon={EDITOR_ICONS.code}
                help="A shortcode is a small piece of text. Paste it on any page, such as your homepage, to show this bundle there."
                title="Shortcode"
                summary="Show this bundle on any page"
                badge={!shortcodeAllowed ? <Badge tone="warning">Advanced plan</Badge> : undefined}
              >
                <BundleShortcodeCard
                  bundleId={bundle.id}
                  isAdvanced={shortcodeAllowed}
                  isLive={bundle.status === "ACTIVE" && bundle.showWidget}
                  productSelectionType={bundle.productSelectionType}
                  selectedProductIds={bundle.selectedProductIds}
                  initialProduct={
                    bundle.shortcodeProductId && bundle.shortcodeProductHandle
                      ? {
                          id: bundle.shortcodeProductId,
                          handle: bundle.shortcodeProductHandle,
                          title: bundle.shortcodeProductTitle || "",
                        }
                      : null
                  }
                />
              </EditorFold>
            )}
          </div>
        </BlockStack>

        <div className="be-side">
          <WidgetPreviewVolume
            title={title}
            product={pricedProduct}
            currency={shopCurrency}
            breaks={quantityBreaks}
          />
          {!isNew && <AddToThemeCard bundleType={bundle.bundleType} />}
        </div>
      </div>
    </Page>
  );
}
