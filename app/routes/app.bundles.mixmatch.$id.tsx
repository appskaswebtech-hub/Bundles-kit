import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useFetcher, useNavigation, useActionData } from "@remix-run/react";
import { useState, useEffect } from "react";
import {
  Page,
  Text,
  BlockStack,
  Box,
  InlineStack,
  Button,
  TextField,
  Select,
  Banner,
  Thumbnail,
  Checkbox,
  Badge,
  DropZone,
  Spinner,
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
import { atLeastOne, cleanDecimal, cleanWhole, discountError, missingDiscountError } from "../utils/numberField";
import { HelpTip } from "../components/HelpTip";
import { AddToThemeCard } from "../components/AddToThemeCard";
import { EditorFold, EditorIcon, EDITOR_ICONS, editorCss } from "../components/BundleEditorUI";
import { formatMoney } from "../utils/currency";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { MixMatchWidgetPreview } from "../components/MixMatchWidgetPreview";
import { syncBundleConfigToDiscount, deleteShopifyDiscount } from "../utils/syncDiscount.server";
import { countBundleProducts, hasEnoughBundleProducts, MIN_BUNDLE_PRODUCTS_MESSAGE } from "../utils/bundleValidation";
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
  if (!minItems || minItems < 1) return "Customers must pick at least 1 item.";
  if (maxItems !== null && (isNaN(maxItems) || maxItems < minItems)) {
    return `The most items can't be less than ${minItems}. Leave it empty for no limit.`;
  }

  if (data.bundleType === "TIERED_MIX_MATCH") {
    const tiers = data.tiers || [];
    if (tiers.length === 0) return "Add at least one discount step.";
    const quantities = tiers.map((t: any) => parseInt(t.quantity, 10));
    if (quantities.some((q: number) => !q || q < 1)) return "Each step needs a quantity of 1 or more.";
    if (new Set(quantities).size !== quantities.length) return "Two steps can't have the same quantity.";
    if (maxItems !== null && quantities.some((q: number) => q > maxItems)) {
      return `A step can't need more than ${maxItems} items, the most customers can pick.`;
    }
    for (const tier of tiers) {
      const tierError = discountError(tier.discountType, tier.discountValue);
      if (tierError) return tierError;
    }
    if (!tiers.some((tier: any) => parseFloat(tier.discountValue) > 0)) {
      return "Add a discount to at least one step. For example, pick 2 and get 10% off.";
    }
  } else {
    const valueError =
      discountError(data.discountType, data.discountValue) ??
      missingDiscountError(data.discountType, data.discountValue);
    if (valueError) return valueError;
    // A fixed bundle price only makes sense for an exact item count.
    if (data.discountType === "FIXED_PRICE" && maxItems !== minItems) {
      return "For a fixed bundle price, set “at least” and “at most” to the same number.";
    }
  }

  // Without repeats, customers can pick each product only once.
  const needed =
    data.bundleType === "TIERED_MIX_MATCH"
      ? Math.max(minItems, Math.min(...data.tiers.map((t: any) => parseInt(t.quantity, 10))))
      : minItems;
  const productCount = countBundleProducts(data.items);
  if (!data.allowDuplicates && needed > productCount) {
    return `Customers must pick ${needed} items, but there are only ${productCount} products. Add more products, or let customers pick the same product more than once.`;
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
    shopCurrency: await getShopCurrency(admin, shop),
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
          prioritySequence: atLeastOne(data.prioritySequence),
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
  const { bundle, itemsData, shopCurrency, shortcode, shortcodeAllowed } = useLoaderData<typeof loader>();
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
  const [triedSave, setTriedSave] = useState(false);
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
    // Start a little above the best step, so a new step works without more typing.
    const bestPercent = Math.max(
      5,
      ...tiers.filter((t) => t.discountType === "PERCENTAGE").map((t) => parseFloat(t.discountValue) || 0),
    );
    setTiers((prev) => [
      ...prev,
      {
        rowId: `new-${Date.now()}`,
        quantity: String(lastQty + 1),
        discountType: "PERCENTAGE",
        discountValue: String(Math.min(bestPercent + 5, 100)),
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
    setTriedSave(true);
    if (error) {
      if (error === MIN_BUNDLE_PRODUCTS_MESSAGE) setTriedSaveWithTooFew(true);
      shopify.toast.show(error, { isError: true, duration: 4000 });
      document
        .getElementById(error === MIN_BUNDLE_PRODUCTS_MESSAGE ? "products-section" : "offer-section")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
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
    { label: "% off the total", value: "PERCENTAGE" },
    { label: "$ off the total", value: "FIXED_AMOUNT" },
    { label: "$ for the whole bundle", value: "FIXED_PRICE" },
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

  const valueError =
    discountError(discountType, discountValue) ??
    (triedSave ? missingDiscountError(discountType, discountValue) : undefined);
  const maxTooLow = maxItems !== "" && Number(maxItems) < Number(minItems);

  // What stopped the last save, unless it is already shown next to its own field.
  const saveProblem = triedSave ? validateMixMatch(buildPayload()) : null;
  const shownAtField =
    saveProblem === MIN_BUNDLE_PRODUCTS_MESSAGE ||
    maxTooLow ||
    (isTiered
      ? tiers.some((t) => discountError(t.discountType, t.discountValue))
      : Boolean(valueError));
  const offerProblem = saveProblem && !shownAtField && (
    <div role="alert">
      <InlineError message={saveProblem} fieldID="offer-section" />
    </div>
  );

  // Only a hint: product prices can change, so saving stays possible.
  const freeHint = (type: string, value: string, quantity: string) => {
    if (type !== "FIXED_AMOUNT") return null;
    const count = Math.max(Number(minItems) || 1, Number(quantity) || 1);
    const prices = items.map((i) => Number(i.price) || 0).sort((a, b) => a - b);
    if (prices.length === 0 || prices[0] <= 0) return null;
    const cheapest = allowDuplicates
      ? prices[0] * count
      : prices.slice(0, count).reduce((sum, p) => sum + p, 0);
    return parseFloat(value) >= cheapest
      ? `The cheapest ${count} ${count === 1 ? "item costs" : "items cost"} ${formatMoney(cheapest, shopCurrency)}, so some bundles would be free.`
      : null;
  };
  const offerHint = freeHint(discountType, discountValue, minItems);

  const selectionRules = (
    <>
      <div className="be-sentence">
        <span>Pick at least</span>
        <div className="be-w-num">
          <TextField
            label="Minimum items"
            labelHidden
            type="number"
            min={1}
            value={minItems}
            onChange={(val) => setMinItems(cleanWhole(val))}
            autoComplete="off"
          />
        </div>
        <span>{minItems === "1" ? "item" : "items"}, and at most</span>
        <div className="be-w-price">
          <TextField
            label="Maximum items"
            labelHidden
            type="number"
            min={1}
            value={maxItems}
            onChange={(val) => setMaxItems(cleanWhole(val))}
            placeholder="No limit"
            autoComplete="off"
          />
        </div>
      </div>
      {maxTooLow && (
        <Text as="p" variant="bodySm" tone="critical">
          The most items can&apos;t be less than {minItems}. Leave it empty for no limit.
        </Text>
      )}
    </>
  );

  const duplicatesCheckbox = (
    <Checkbox
      label="Customers can pick the same product more than once"
      checked={allowDuplicates}
      onChange={setAllowDuplicates}
    />
  );

  return (
    <Page
      title={isNew ? `New ${isTiered ? "tiered mix & match" : "mix & match"} bundle` : bundle.name}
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
                helpText="Shown at checkout"
                autoComplete="off"
              />
              <TextField
                label="Title"
                value={title}
                onChange={setTitle}
                helpText="Shown above the products"
                autoComplete="off"
              />
            </div>
          </div>

          <div className="be-card be-card--pad" id="products-section">
            <div className="be-head">
              <span className="be-chip"><EditorIcon d={EDITOR_ICONS.grid} /></span>
              <div className="be-head__text">
                <Text as="h2" variant="headingMd">Products customers can choose from<HelpTip text="Customers build their own bundle from these products. The bundle box is shown on the pages of these products." /></Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  {items.length === 0
                    ? "Customers build their own bundle from these"
                    : `${items.length} ${items.length === 1 ? "product" : "products"} selected`}
                </Text>
              </div>
              {items.length > 0 && (
                <Button icon={PlusIcon} onClick={openProductPicker}>Select products</Button>
              )}
            </div>

            {showProductsWarning && (
              <div className="mm-warning">
                <Banner tone="critical">
                  <p>{MIN_BUNDLE_PRODUCTS_MESSAGE}</p>
                </Banner>
              </div>
            )}

            {items.length === 0 && (
              <div className="mm-none">
                <Text as="p" fontWeight="semibold">No products selected yet</Text>
                <Text as="p" variant="bodySm" tone="subdued">Add at least two products customers can mix and match.</Text>
                <Button variant="primary" icon={PlusIcon} onClick={openProductPicker}>Select products</Button>
              </div>
            )}

            {items.map((item: any) => (
              <div className="be-item" key={item.productId}>
                <Thumbnail source={item.image || ImageIcon} alt={item.title} size="small" />
                <div className="be-head__text">
                  <Text as="p" fontWeight="semibold">{item.title}</Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    From {formatMoney(item.price, shopCurrency)},{" "}
                    {item.variantIds?.length
                      ? `${item.variantIds.length} ${item.variantIds.length === 1 ? "variant" : "variants"}`
                      : "all variants"}
                  </Text>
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

          {isTiered ? (
            <div className="be-card be-card--pad" id="offer-section">
              <div className="be-head">
                <span className="be-chip"><EditorIcon d={EDITOR_ICONS.bars} /></span>
                <div className="be-head__text">
                  <Text as="h2" variant="headingMd">Discount steps<HelpTip text="Customers who pick more can save more. The highest step they reach is applied to the whole bundle. For example, 2 items get 10% off and 5 items get 25% off." /></Text>
                  <Text as="p" variant="bodySm" tone="subdued">The more they pick, the more they save</Text>
                </div>
                <Button icon={PlusIcon} onClick={addTier}>Add step</Button>
              </div>
              {tiers.map((tier) => {
                const tierError = discountError(tier.discountType, tier.discountValue);
                const tierHint = freeHint(tier.discountType, tier.discountValue, tier.quantity);
                return (
                  <div className="be-offer" key={tier.rowId}>
                    <div className="be-offer__main">
                      <span>Pick</span>
                      <div className="be-w-num">
                        <TextField
                          label="Items"
                          labelHidden
                          type="number"
                          min={1}
                          value={tier.quantity}
                          onChange={(val) => updateTier(tier.rowId, "quantity", cleanWhole(val))}
                          autoComplete="off"
                        />
                      </div>
                      <span>get</span>
                      <div className="be-w-num">
                        <TextField
                          label="Value"
                          labelHidden
                          type="number"
                          value={tier.discountValue}
                          min={0}
                          max={tier.discountType === "PERCENTAGE" ? 100 : undefined}
                          error={Boolean(tierError)}
                          onChange={(val) => updateTier(tier.rowId, "discountValue", cleanDecimal(val))}
                          autoComplete="off"
                        />
                      </div>
                      <div className="mm-w-step">
                        <Select
                          label="Discount"
                          labelHidden
                          options={tierDiscountTypeOptions}
                          value={tier.discountType}
                          onChange={(val) => updateTier(tier.rowId, "discountType", val)}
                        />
                      </div>
                      <div className="be-offer__end">
                        <Button
                          variant="tertiary"
                          icon={DeleteIcon}
                          accessibilityLabel="Remove step"
                          onClick={() => removeTier(tier.rowId)}
                        />
                      </div>
                    </div>
                    {tierError && (
                      <div className="be-offer__note">
                        <Text as="p" variant="bodySm" tone="critical">{tierError}</Text>
                      </div>
                    )}
                    {!tierError && tierHint && (
                      <div className="be-offer__note">
                        <Text as="p" variant="bodySm" tone="caution">{tierHint}</Text>
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="mm-rules mm-rules--line">
                {selectionRules}
                {duplicatesCheckbox}
                {offerProblem}
              </div>
            </div>
          ) : (
            <div className="be-card be-card--pad" id="offer-section">
              <div className="be-head">
                <span className="be-chip"><EditorIcon d={EDITOR_ICONS.tag} /></span>
                <div className="be-head__text">
                  <Text as="h2" variant="headingMd">The offer<HelpTip text="The discount starts when customers pick enough items. It is taken off the price of all the picked products together. For example, $100 of products with 10% off costs $90." /></Text>
                  <Text as="p" variant="bodySm" tone="subdued">Applied automatically at checkout</Text>
                </div>
              </div>
              <div className="mm-rules">
                {selectionRules}
                <div className="be-sentence">
                  <span>{discountType === "FIXED_PRICE" ? "They pay" : "They get"}</span>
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
                {!valueError && offerHint && (
                  <Text as="p" variant="bodySm" tone="caution">{offerHint}</Text>
                )}
                {discountType === "FIXED_PRICE" && (
                  <Text as="p" variant="bodySm" tone="subdued">
                    Customers pay this price for exactly {minItems || "N"} items. Set &quot;at
                    least&quot; and &quot;at most&quot; to the same number.
                  </Text>
                )}
                {duplicatesCheckbox}
                {offerProblem}
              </div>
            </div>
          )}

          <div className="be-card">
            <EditorFold
              id="text"
              icon={EDITOR_ICONS.text}
              help="Change the words customers see in the bundle box on your product page."
              title="Widget text"
              summary="Description, progress message, button and more"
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
                  label="Progress text"
                  value={progressText}
                  onChange={setProgressText}
                  helpText="Shown until the bundle is complete. {{remaining}} is the number of items left."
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
                <div className="be-two">
                  <TextField
                    label="Button text"
                    value={ctaButtonText}
                    onChange={setCtaButtonText}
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
              id="cart"
              icon={EDITOR_ICONS.cart}
              help="Choose how the bundle looks in the cart: one bundle line, or a separate line for each product."
              title="Cart and checkout"
              summary={displayAsBundleLine ? "Shown as one bundle line" : "Each product shown on its own line"}
            >
              <BlockStack gap="400">
                <Checkbox
                  label="Show as one bundle line in cart and checkout"
                  helpText="The picked products are grouped under one line with the bundle's name and image."
                  checked={displayAsBundleLine}
                  onChange={setDisplayAsBundleLine}
                />
                {displayAsBundleLine && (
                  <>
                    <Text as="p" fontWeight="semibold">Bundle image</Text>
                    <div className="mm-image">
                      <Thumbnail
                        source={bundleImageUrl || fallbackImage || ImageIcon}
                        alt="Bundle image"
                        size="large"
                      />
                      <div className="mm-image__drop">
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
                    </div>
                    {bundleImageUrl ? (
                      <InlineStack>
                        <Button variant="plain" tone="critical" onClick={() => setBundleImageUrl("")}>
                          Remove image
                        </Button>
                      </InlineStack>
                    ) : (
                      <Text as="p" variant="bodySm" tone="subdued">
                        No image uploaded. The first product&apos;s image is used.
                      </Text>
                    )}
                    <Banner tone="info">
                      <p>
                        The app creates a hidden product with this bundle&apos;s name for the bundle
                        line. Carts with subscription items still show each product on its own line.
                        Checkout always lists the picked products. To list them in your cart too, turn on
                        &quot;Bundle cart display&quot; in your theme editor (Online Store → Themes →
                        Customize → App embeds).
                      </p>
                    </Banner>
                  </>
                )}
              </BlockStack>
            </EditorFold>

            {/* The shortcode needs the saved bundle's id */}
            {!isNew && (
              <EditorFold
                id="shortcode"
                icon={EDITOR_ICONS.code}
                help="A shortcode is a small piece of text. Paste it on any page, such as your homepage, to show this bundle there."
                title="Shortcode"
                summary="Show this bundle on any page"
                badge={!shortcodeAllowed ? <Badge tone="warning">Advanced plan</Badge> : undefined}
              >
                <BlockStack gap="300">
                  {!shortcodeAllowed && (
                    <Banner
                      tone="warning"
                      action={{ content: "Upgrade plan", url: "/app/billing" }}
                    >
                      <p>Bundle shortcode is available on the Advanced plan. The widget won&apos;t show on your store until you upgrade.</p>
                    </Banner>
                  )}
                  <Text as="p" tone="subdued">
                    Paste this shortcode into any page to show this bundle outside product pages.
                    Make sure the &quot;Bundle shortcode&quot; app embed is enabled in your theme.
                  </Text>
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
              </EditorFold>
            )}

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
            totalPriceTemplate={totalPriceTemplate}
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

const pageCss = `
.mm-none { display: grid; justify-items: center; gap: 4px; padding: 30px 20px; border: 1.5px dashed #cfcadf; border-radius: 12px; text-align: center; }
.mm-none .Polaris-Button { margin-top: 10px; }
.mm-warning { margin-bottom: 12px; }
.mm-rules { display: grid; gap: 12px; }
.mm-rules--line { margin-top: 16px; padding-top: 16px; border-top: 1px solid #eeeef1; }
.mm-w-step { width: 160px; }
.mm-image { display: flex; align-items: center; gap: 16px; }
.mm-image__drop { flex: 1; min-width: 0; max-width: 300px; }
`;
