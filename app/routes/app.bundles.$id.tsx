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
import { checkSmartSubscriptionInstalled } from "../utils/checkSmartSubscription.server";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { useState, useCallback, useEffect } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  Box,
  InlineStack,
  Badge,
  Divider,
  Banner,
  Button,
  TextField,
  Select,
  Checkbox,
  RadioButton,
  InlineGrid,
  Link,
  Icon,
  Modal
} from "@shopify/polaris";
import { DeleteIcon, PlusIcon,ProductFilledIcon,StatusActiveIcon  } from "@shopify/polaris-icons";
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
import { firstQuantityRangeError, lastQuantity, quantityRangeError } from "../utils/quantityRange";
import { checkAppAccess } from "../utils/checkAccess.server";
import { WidgetPreview } from "../components/WidgetPreview";
import { syncBundleConfigToDiscount, deleteShopifyDiscount } from "../utils/syncDiscount.server";
import { handleSaveShortcode, canUseShortcode } from "../utils/shortcode.server";
import { BundleShortcodeCard } from "../components/BundleShortcodeCard";




// ---------------------

import { useAppBridge } from "@shopify/app-bridge-react";
// ---------------------

// ----------------------
export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;

  // Get current plan for feature gating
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
        "QUANTITY_BREAKS",
      )) as unknown as NonNullable<typeof saved>)
    : saved;

  if (!bundle) throw new Response("Bundle not found", { status: 404 });




  const bundleSubscriptionSettings = await db.bundleSubscriptionSettings.findFirst({
  where: { bundle_id: params.id },   // UUID string
    });
// loader function ke andar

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
        }));
    }
  }

  const shortcodeAllowed = await canUseShortcode(activePlan, shop);

  return json({ bundle, shop, selectedProductsData, activePlan, bundleSubscriptionSettings, shortcodeAllowed });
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

    // bundle_id isn't a real FK relation, so it doesn't cascade — clean it up manually
    await db.bundleSubscriptionSettings.deleteMany({
      where: { bundle_id: params.id },
    });

    // Check how many active bundles remain for this shop
    const remainingCount = await db.bundle.count({
      where: { shop, status: "ACTIVE" },
    });

    try {
      if (remainingCount === 0) {
        // No bundles left — remove the Shopify discount entirely
        await deleteShopifyDiscount(admin, shop);
      } else {
        // Other bundles still exist — update the discount metafield
        await syncBundleConfigToDiscount(admin, shop);
      }
    } catch (err) {
      console.error("[Bundler] Post-delete sync failed:", err);
    }

    return redirect("/app/bundles");
  }

  // SAVE BUNDLE
  if (intent === "save") {
  try {
    const data = JSON.parse(formData.get("data") as string);
    const nameRejected = await rejectBundleName(shop, data.name, params.id!);
    if (nameRejected) return nameRejected;
    const rangeError = firstQuantityRangeError(data.quantityBreaks);
    if (rangeError) return json({ success: false, error: rangeError }, { status: 400 });
   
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
        prioritySequence: parseInt(data.prioritySequence) || 1,
        productSelectionType: data.productSelectionType,
        selectedProductIds: data.selectedProductIds || null,
        applyOnSubscriptions: data.applyOnSubscriptions,
        numberOfRenewals: data.numberOfRenewals,
      },
    });

    //Smart Subscription integration code
    try {
    await db.bundleSubscriptionSettings.upsert({
  where: { bundle_id: params.id! },
  create: {
  bundle_id: params.id!,
  enable_smart_subscription: data.integrateSmartSubscrb,
  subscription_enabled: data.applyOnSubscriptions ?? false,
  smart_subscription_installed: true,
  subscription_only_product_ids: data.integrateSmartSubscrb
    ? JSON.stringify(data.subscriptionOnlyProductIds ?? [])
    : null,
  label: data.integrateSmartSubscrbLabel || "Subscribe & Save",
  status: data.status ?? "inactive",
},
update: {
  enable_smart_subscription: data.integrateSmartSubscrb,
  subscription_enabled: data.applyOnSubscriptions ?? false,
  smart_subscription_installed: true,
  subscription_only_product_ids: data.integrateSmartSubscrb
    ? JSON.stringify(data.subscriptionOnlyProductIds ?? [])
    : null,
  label: data.integrateSmartSubscrbLabel || "Subscribe & Save",
  status: data.status ?? "inactive",
}
});
} catch (err) {
  console.error("[Bundler] Subscription settings upsert failed:", err);
  // chaho to yahin se error throw kar do ya silently continue karo
}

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
  } catch (err) {
    console.error("[BundleEdit] Save failed:", err);
    return json({ success: false, error: "Failed to save bundle. Please try again." }, { status: 500 });
  }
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
    ? createThenSave(args, ["QUANTITY_BREAKS"], editAction)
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
  
  const { bundle, selectedProductsData, activePlan, bundleSubscriptionSettings, shortcodeAllowed } = useLoaderData<typeof loader>();
  const isAdvanced = activePlan === "advanced";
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

const [pickerOpen, setPickerOpen] = useState(false);
const [activeProductOption, setActiveProductOption] = useState<string | null>(null);
const [subscriptionOnly, setSubscriptionOnly] = useState(false);
//const [productOptions, setProductOptions] = useState<{[key: string]: {subscriptionOnly: boolean}}>({});
const [productOptions, setProductOptions] = useState<{
  [key: string]: { subscriptionOnly: boolean };
}>(() => {
  if (!bundleSubscriptionSettings?.subscription_only_product_ids) return {};
  try {
    const ids: string[] = JSON.parse(
      bundleSubscriptionSettings.subscription_only_product_ids,
    );
    const initial: { [key: string]: { subscriptionOnly: boolean } } = {};
    ids.forEach((id) => {
      initial[id] = { subscriptionOnly: true };
    });
    return initial;
  } catch {
    return {};
  }
});



const [selectedProductIds, setSelectedProductIds] = useState<string[]>(
  bundle.selectedProductIds ? JSON.parse(bundle.selectedProductIds) : [],
);
const [activeProduct, setActiveProduct] = useState<string | null>(null);

const handleOption = (productId: string) => {
  setActiveProductOption(productId);
  setSubscriptionOnly(productOptions[productId]?.subscriptionOnly ?? false); // existing value load karo
};

const saveOption = () => {
  setProductOptions(prev => ({
    ...prev,
    [activeProductOption!]: { subscriptionOnly }
  }));
  setActiveProductOption(null);
  setSubscriptionOnly(false); // reset for next time
};

// Sirf IDs store karta hai (DB ke liye)
const [selectedProduct, setSelectedProduct] = useState<string | null>(null);
const [showModal, setShowModal] = useState(false);

const toggleProductSelection = (id: string, checked: boolean) => {
  if (checked) {
    setCheckedForDelete((prev) => [...prev, id]);
  } else {
    setCheckedForDelete((prev) => prev.filter((pid) => pid !== id));
  }
};

const removeSelectedProducts = () => {
  setSelectedProductIds((prev) => prev.filter((id) => !checkedForDelete.includes(id)));
  setSelectedProducts((prev) => prev.filter((p) => !checkedForDelete.includes(p.id)));
  setCheckedForDelete([]); // clear delete-selection after delete
};


// Full product objects store karta hai (UI display ke liye)
const [selectedProducts, setSelectedProducts] = useState<any[]>(
  selectedProductsData  // ← Shopify API se aaya hua data
);
const [checkedForDelete, setCheckedForDelete] = useState<string[]>([]);
const allSelected = selectedProductIds.length > 0 && checkedForDelete.length === selectedProductIds.length;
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
 const [integrateSmartSubscrb, setIntegrateSmartSubscrb] = useState(
  bundleSubscriptionSettings?.enable_smart_subscription ?? false
);
  const [integrateSmartSubscrbLabel, setIntegrateSmartSubscrbLabel] = useState(
  bundleSubscriptionSettings?.label ?? "Subscribe & Save"
);
          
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
      const lastDiscount = prev.length > 0 ? (prev[prev.length - 1].discountValue || 0) : 0;
      const nextDiscount = Math.min(lastDiscount + 10, 90);
      return [
        ...prev,
        { ...defaultBreak(), quantity: nextQty, discountValue: nextDiscount },
      ];
    });
  }, []);

  const removeBreak = useCallback((index: number) => {
    setQuantityBreaks((prev: any[]) => prev.filter((_: any, i: number) => i !== index));
  }, []);

  const handleSave = () => {
    
    const formData = new FormData();
    formData.set("intent", "save");
    const subscriptionOnlyProductIds = Object.keys(productOptions).filter(
    (productId) => productOptions[productId]?.subscriptionOnly === true,
  );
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
        integrateSmartSubscrb,
        integrateSmartSubscrbLabel,
        subscriptionOnlyProductIds,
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
    { label: "Percentage discount (%)", value: "PERCENTAGE" },
    { label: "Fixed amount ($)", value: "FIXED_AMOUNT" },
    { label: "Fixed price per item ($)", value: "FIXED_PRICE" },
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



const css = `
.Polaris-Page {
  --p-color-bg-fill-brand: #5b2be0;
  --p-color-bg-fill-brand-hover: #4a1fd0;
  --p-color-bg-fill-brand-active: #3f18b8;
  --p-color-border-focus: #5b2be0;
  --p-color-text-link: #5b2be0;
}
.Polaris-Page-Header__PrimaryActionWrapper .Polaris-Button--variantPrimary,
.qb .Polaris-Button--variantPrimary {
  background: linear-gradient(135deg, #5b2be0 0%, #4a1fd0 100%);
  box-shadow: 0 6px 16px rgba(91, 43, 224, 0.3);
  border-radius: 10px;
}
  body {
    background: radial-gradient(900px 380px at 50% 0%, #f3efff 0%, transparent 70%), linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%) !important;
    font-family: Inter, -apple-system, "Segoe UI", Roboto, sans-serif;
    --purple-900: #1e1b4b;
    --purple-600: #5b2be0;
    --purple-200: #e4dcfb;
    --purple-100: #eee9fc;
    --purple-50: #f7f5ff;
    --green-700: #0f9d3a;
    --green-100: #dcf7e4;
    --ink: #0f1230;
    --muted: #5b6078;
    --line: #ebe8f5;
    position: relative;

    border-radius: 16px;
    background: radial-gradient(900px 380px at 50% 0%, #f3efff 0%, transparent 70%), linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%);
    font-family: Inter, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.Polaris-Page {
    max-width: 1200px !important;
    padding-bottom: 50px !important;
}
// .qb {
//   --purple-900: #1e1b4b;
//   --purple-600: #5b2be0;
//   --purple-200: #e4dcfb;
//   --purple-100: #eee9fc;
//   --purple-50: #f7f5ff;
//   --green-700: #0f9d3a;
//   --green-100: #dcf7e4;
//   --ink: #0f1230;
//   --muted: #5b6078;
//   --line: #ebe8f5;
//   position: relative;
//   overflow: hidden;
//   padding: 24px;
//   border-radius: 16px;
//   background:
//     radial-gradient(900px 380px at 50% 0%, #f3efff 0%, transparent 70%),
//     linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%);
//   font-family: Inter, -apple-system, "Segoe UI", Roboto, sans-serif;
// }
// .qb::before,
// .qb::after {
//   content: "";
//   position: absolute;
//   border-radius: 50%;
//   background: #e6defa;
//   opacity: 0.5;
//   pointer-events: none;
// }
.qb::before { width: 300px; height: 300px; top: -160px; left: -110px; }
.qb::after { width: 260px; height: 260px; bottom: -120px; right: -90px; }
.qb > * { position: relative; z-index: 1; }
.qb .Polaris-Banner { border-radius: 14px; overflow: hidden; }
.qb-section {
  position: relative;
  overflow: hidden;
  border-radius: 18px;
  background: #fff;
  border: 1.5px solid #e9e5f5;
  box-shadow: 0 10px 30px rgba(91, 43, 224, 0.08);
}
.qb-section::before {
  content: "";
  position: absolute;
  top: -80px;
  right: -70px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  background: radial-gradient(circle, #eadffb 0%, rgba(234, 223, 251, 0) 70%);
  pointer-events: none;
}
.qb-section > * { position: relative; }
.qb-section .Polaris-ShadowBevel { box-shadow: none; background: transparent; }
.qb-section .Polaris-ShadowBevel::before { display: none; }
.qb-section .Polaris-Box { background: transparent; }
.qb-head { display: flex; align-items: center; gap: 12px; }
.qb-chip {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 11px;
  background: var(--purple-100);
  color: var(--purple-600);
}
.qb-chip svg { width: 20px; height: 20px; }
.qb-chip--green { background: var(--green-100); color: var(--green-700); }
.qb-head .Polaris-Text--headingMd { font-weight: 800; color: var(--purple-900); }
.qb-break {
  padding: 20px;
  border-radius: 14px;
  background: var(--purple-50);
  border: 1px solid var(--line);
}
.qb-break + .qb-break { margin-top: 16px; }
.qb-break-title { display: flex; align-items: center; gap: 10px; }
.qb-pill {
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--purple-200);
  color: var(--purple-600);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.5px;
}
.qb-break .Polaris-Text--headingSm { color: var(--purple-900); font-weight: 800; }
.qb-products-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  font-size: 15px;
  font-weight: 800;
  color: var(--purple-900);
}
.qb-row {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--purple-50);
  border: 1px solid var(--line);
}
.qb-smart {
  overflow: hidden;
  border-radius: 18px;
  background: #fff;
}
.qb-smart__top {
  padding: 24px;
  border-bottom: 1px solid var(--line);
  background: linear-gradient(135deg, #f3efff 0%, #ffffff 70%);
}
.qb-smart__bottom { padding: 24px; }
.qb-input {
  width: 100%;
  padding: 11px 14px;
  border: 1px solid #d5d0ea;
  border-radius: 10px;
  font-size: 14px;
  outline: none;
  background: #fff;
  color: var(--ink);
  box-sizing: border-box;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.qb-input:focus {
  border-color: var(--purple-600);
  box-shadow: 0 0 0 3px rgba(91, 43, 224, 0.15);
}
.qb-locked { opacity: 0.4; pointer-events: none; }
@media (max-width: 720px) {

}
`;

const Ico = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const ICONS = {
  info: "M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
  sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  layers: "M12 2l10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  tag: "M19 5L5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  box: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3.3 7L12 12l8.7-5M12 22V12",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  check: "M9 12l2 2 4-4M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
};

  return (
    <Page
      title="Quantity Break"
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
      <style>{css}</style>
      <div className="qb">
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Banner tone="info" onDismiss={() => {}}>
              <p>
                Quantity break widget will be displayed above add to cart buttons on product pages.
                Discounts are automatically applied at checkout.
              </p>
            </Banner>

            <div className="qb-section">
              <Card>
                <BlockStack gap="400">
                  <div className="qb-head">
                    <span className="qb-chip"><Ico d={ICONS.info} /></span>
                    <Text as="h2" variant="headingMd">
                      General information
                    </Text>
                  </div>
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
                </BlockStack>
              </Card>
            </div>

            <div className="qb-section">
              <Card>
                <BlockStack gap="400">
                  <div className="qb-head">
                    <span className="qb-chip"><Ico d={ICONS.sliders} /></span>
                    <Text as="h2" variant="headingMd">
                      Bundle settings
                    </Text>
                  </div>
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
                  <Divider />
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
              </Card>
            </div>

            <div className="qb-section">
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <div className="qb-head">
                      <span className="qb-chip"><Ico d={ICONS.layers} /></span>
                      <Text as="h2" variant="headingMd">
                        Discount combinations
                      </Text>
                    </div>
                    {!isAdvanced && (
                      <Badge tone="warning">Advanced plan</Badge>
                    )}
                  </InlineStack>

                  {isAdvanced ? (
                    <BlockStack gap="300">
                      <Text as="p" variant="bodySm" tone="subdued">
                        Control whether this bundle discount can stack with other active discounts at checkout.
                      </Text>
                      <Checkbox
                        label="Product Discounts"
                        helpText="Stack with product discount codes"
                        checked={productDiscounts}
                        onChange={setProductDiscounts}
                      />
                      <Checkbox
                        label="Order Discounts"
                        helpText="Stack with order-level discount codes"
                        checked={orderDiscounts}
                        onChange={setOrderDiscounts}
                      />
                      <Checkbox
                        label="Shipping Discounts"
                        helpText="Stack with free shipping discount codes"
                        checked={shippingDiscounts}
                        onChange={setShippingDiscounts}
                      />
                    </BlockStack>
                  ) : (
                    <BlockStack gap="300">
                      <Banner tone="warning">
                        <Text as="p" variant="bodySm">
                          Discount combination controls are available on the <strong>Advanced plan</strong>.
                          Upgrade to choose whether your bundle discount stacks with product, order, or shipping discounts.
                        </Text>
                      </Banner>
                      <div className="qb-locked">
                        <BlockStack gap="300">
                          <Checkbox label="Product Discounts" checked disabled onChange={() => {}} />
                          <Checkbox label="Order Discounts" checked disabled onChange={() => {}} />
                          <Checkbox label="Shipping Discounts" checked disabled onChange={() => {}} />
                        </BlockStack>
                      </div>
                      <Button 
                        variant="primary"
                        onClick={() => navigate("/app/billing")}
                      >
                        Upgrade to Advanced
                      </Button>
                    </BlockStack>
                  )}
                </BlockStack>
              </Card>
            </div>

            <div className="qb-section">
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <div className="qb-head">
                      <span className="qb-chip"><Ico d={ICONS.tag} /></span>
                      <Text as="h2" variant="headingMd">
                        Quantity breaks
                      </Text>
                    </div>
                    <Button icon={PlusIcon} onClick={addBreak}>
                      Add quantity break
                    </Button>
                  </InlineStack>

                  {quantityBreaks.map((qb: any, idx: number) => (
                    <div className="qb-break" key={qb.id || idx}>
                      <Box>
                        <BlockStack gap="300">
                          <InlineStack align="space-between" blockAlign="center">
                            <div className="qb-break-title">
                              <span className="qb-pill">#{idx + 1}</span>
                              <Text as="h3" variant="headingSm">
                                QUANTITY BREAK #{idx + 1}
                              </Text>
                            </div>
                            {idx > 0 && (
                              <Button
                                variant="plain"
                                tone="critical"
                                icon={DeleteIcon}
                                onClick={() => removeBreak(idx)}
                              >
                                Remove
                              </Button>
                            )}
                          </InlineStack>

                          <InlineGrid columns={2} gap="400">
                            <Select
                              label="Type"
                              options={breakTypeOptions}
                              value={qb.type}
                              onChange={(val) => updateBreak(idx, "type", val)}
                              helpText={
                                idx === 0
                                  ? "The first option needs to always be fixed quantity for one item."
                                  : "Select the type of volume discount you prefer."
                              }
                            />
                            <TextField
                              label="Quantity"
                              type="number"
                              value={String(qb.quantity)}
                              onChange={(val) => updateBreak(idx, "quantity", parseInt(val) || 0)}
                              helpText={
                                idx === 0
                                  ? "The first option needs to always be for only one item."
                                  : undefined
                              }
                              autoComplete="off"
                              disabled={idx === 0}
                            />
                          </InlineGrid>

                          {qb.type === "QUANTITY_RANGE" && (
                            <TextField
                              label="Max quantity"
                              type="number"
                              value={String(qb.maxQuantity || "")}
                              error={quantityRangeError(qb)}
                              onChange={(val) =>
                                updateBreak(idx, "maxQuantity", val ? parseInt(val) : null)
                              }
                              autoComplete="off"
                            />
                          )}

                          <InlineGrid columns={2} gap="400">
                            <Select
                              label="Discount"
                              options={discountTypeOptions}
                              value={qb.discountType}
                              onChange={(val) => updateBreak(idx, "discountType", val)}
                            />
                            <TextField
                              {...discountValueField(qb.discountType, qb.discountValue, qb.quantity)}
                              type="number"
                              value={String(qb.discountValue)}
                              onChange={(val) => {
                                const parsed = val === "" ? 0 : parseFloat(val);
                                const newVal = isNaN(parsed) ? 0 : parsed;
                                updateBreak(idx, "discountValue", newVal);
                                if (!qb.savingsText.includes("{{discount_value}}")) {
                                  updateBreak(idx, "savingsText", "Save {{discount_value}}{{discount_unit}}");
                                }
                              }}
                              autoComplete="off"
                              disabled={idx === 0}
                            />
                          </InlineGrid>

                          <InlineGrid columns={2} gap="400">
                            <TextField
                              label="Savings text"
                              value={qb.savingsText}
                              onChange={(val) => updateBreak(idx, "savingsText", val)}
                              helpText="{{discount_value}} and {{discount_unit}} placeholders will be replaced."
                              autoComplete="off"
                            />
                            <TextField
                              label="Description"
                              value={qb.description}
                              onChange={(val) => updateBreak(idx, "description", val)}
                              helpText="{{quantity}}, {{max_quantity}} and {{min_value}} placeholders will be replaced."
                              autoComplete="off"
                            />
                          </InlineGrid>

                          {idx < quantityBreaks.length - 1 && <Divider />}
                        </BlockStack>
                      </Box>
                    </div>
                  ))}
                </BlockStack>
              </Card>
            </div>

            <div className="qb-section">
              <Card>
                <BlockStack gap="400">
                  <div className="qb-head">
                    <span className="qb-chip"><Ico d={ICONS.check} /></span>
                    <Text as="h2" variant="headingMd">
                      Product selection type
                    </Text>
                  </div>
                  <RadioButton
                    label="Apply only to specific products (select them below)"
                    id="specific"
                    checked={productSelectionType === "SPECIFIC_PRODUCTS"}
                    onChange={() => setProductSelectionType("SPECIFIC_PRODUCTS")}
                  />
                  <RadioButton
                    label="Apply this discount to all products in the shop"
                    id="all"
                    checked={productSelectionType === "ALL_PRODUCTS"}
                    onChange={() => setProductSelectionType("ALL_PRODUCTS")}
                  />
                  <Text as="p" variant="bodySm" tone="subdued">
                    Select if you want to apply to all products or only specific products in your shop.
                  </Text>
                </BlockStack>
              </Card>
            </div>

            {productSelectionType === "SPECIFIC_PRODUCTS" && (
              <div className="qb-section">
                <Card>
                  <InlineStack gap="200" align="start">
                    <div className="qb-products-head">
                      <span className="qb-chip">
                        <Icon source={ProductFilledIcon} tone="subdued" />
                      </span>
                      <span>Discounted products in bundle</span>
                    </div>
                  </InlineStack>

                  {selectedProductIds.length > 0 && (
                    <BlockStack gap="200">
                      {checkedForDelete.length <= 0 ? (
                        <Checkbox
                          label={`Showing ${selectedProductIds.length} products`}
                          checked={allSelected}
                          onChange={(checked) => {
                            if (checked) {
                              setCheckedForDelete(selectedProductIds);
                            }
                          }}
                        />
                      ) : (
                        <InlineStack gap="200">
                          <Checkbox
                            label={`${checkedForDelete.length} Selected`}
                            checked={allSelected}
                            onChange={(checked) => {
                              if (checked) {
                                setCheckedForDelete(selectedProductIds);
                              }
                            }}
                          />
                          <Button tone="critical" onClick={removeSelectedProducts}>
                            Delete
                          </Button>
                        </InlineStack>
                      )}

                      {selectedProducts.map((product: any) => (
                        <div className="qb-row" key={product.id}>
                          <InlineStack align="space-between" blockAlign="center">
                            <InlineStack gap="300" blockAlign="center">
                              <Checkbox
                                label={`Select ${product.title}`}
                                labelHidden
                                checked={checkedForDelete.includes(product.id)}
                                onChange={(checked) => toggleProductSelection(product.id, checked)}
                              />
                              <Text as="p" variant="bodySm">{product.title}</Text>
                            </InlineStack>
                            <InlineStack gap="800">
                              {productOptions[product.id]?.subscriptionOnly && (
                                <Icon source={StatusActiveIcon} tone="primary" />
                              )}
                              <Button onClick={() => handleOption(product.id)}>
                                Option
                              </Button>
                            </InlineStack>
                          </InlineStack>
                        </div>
                      ))}

                      <Divider />
                      <Modal
                        open={!!activeProductOption}
                        onClose={() => setActiveProductOption(null)}
                        title="Additional product options"
                      >
                        <Modal.Section>
                          <BlockStack gap="300">
                            <Checkbox
                              label="Set this product as a subscription-only product within a bundle"
                              checked={subscriptionOnly}
                              onChange={setSubscriptionOnly}
                            />
                            <Text as="p" variant="bodySm">
                              This means that the bundle discount will only apply if the customer
                              selects a subscription plan for this product.
                            </Text>
                            <Text as="p" variant="bodySm" tone="subdued">
                              In order for this to work, you will have to install the Seal
                              Subscriptions app and enable the integration in Bundler &gt; Settings
                              &gt; Subscriptions
                            </Text>
                            <Divider />
                            <Button onClick={saveOption}>Save</Button>
                          </BlockStack>
                        </Modal.Section>
                      </Modal>
                    </BlockStack>
                  )}

                  <Box paddingBlockStart="400">
                    <InlineStack align="end">
                      <Button
                        onClick={openProductPicker}
                        variant="primary"
                      >
                        Select products
                      </Button>
                    </InlineStack>
                  </Box>
                </Card>
              </div>
            )}

            <div className="qb-section">
              <Card padding="0">
                <div className="qb-smart">
                  <div className="qb-smart__top">
                    <BlockStack gap="300">
                      <div className="qb-head">
                        <span className="qb-chip"><Ico d={ICONS.repeat} /></span>
                        <Text as="h2" variant="headingMd">
                          Smart Subscriptions integration
                        </Text>
                      </div>

                      <Text as="p" variant="bodyMd">
                        Check the box below to integrate{" "}
                        <Link
                          url="https://apps.shopify.com/kas-subscription"
                          target="_blank"
                        >
                          Smart Subscriptions
                        </Link> {""}
                        widget into the quantity break. To show the widget, you must
                        also have auto-charging subscription rules configured for
                        the same products that this quantity break is applied to.
                      </Text>
                    </BlockStack>
                  </div>

                  <div className="qb-smart__bottom">
                    <BlockStack gap="400">
                      <Checkbox
                        label="Enable Smart Subscriptions integration"
                        checked={integrateSmartSubscrb}
                        onChange={(checked) => {
                          setIntegrateSmartSubscrb(checked);
                        }}
                      />

                      {integrateSmartSubscrb && (
                        <BlockStack gap="200">
                          <Text as="p" variant="bodyMd">
                            Subscription checkbox label:
                          </Text>

                          <input
                            type="text"
                            className="qb-input"
                            value={integrateSmartSubscrbLabel}
                            onChange={(e) =>
                              setIntegrateSmartSubscrbLabel(e.target.value)
                            }
                            placeholder="Subscribe & Save"
                          />
                        </BlockStack>
                      )}
                    </BlockStack>
                  </div>
                </div>
              </Card>
            </div>

            <div className="qb-section">
              {!isNew && (
              <BundleShortcodeCard
                bundleId={bundle.id}
                isAdvanced={shortcodeAllowed}
                isLive={bundle.status === "ACTIVE" && bundle.showWidget}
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
              )}
            </div>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <Box position="sticky" insetBlockStart="400">
            <WidgetPreview
              title={title}
              breaks={quantityBreaks.map((qb: any) => ({
                quantity: qb.quantity,
                maxQuantity: qb.maxQuantity,
                discountType: qb.discountType,
                discountValue: qb.discountValue,
                description: qb.description,
                savingsText: qb.savingsText,
              }))}
            />
          </Box>
        </Layout.Section>
      </Layout>
      </div>
    </Page>
  );

}
