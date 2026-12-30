import type { ActionFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { canAddBundle, getShopPlanFromDB } from "./planUtils";
import { canCreateType } from "./planFeatures";
import { saveBundlePlan } from "./bundlePlan.server";
import { getBundleEditPath, NEW_BUNDLE_ID } from "./bundleRoutes";

const DEFAULTS: Record<string, { name: string; title: string }> = {
  CLASSIC_BUNDLE: { name: "Classic bundle", title: "Get a discount!" },
  QUANTITY_BREAKS: { name: "Quantity breaks", title: "BUY IN BULK AND GET A DISCOUNT!" },
  VOLUME_DISCOUNT: { name: "Volume discount", title: "BUY IN BULK AND GET A DISCOUNT!" },
  STANDALONE_BUNDLE: { name: "Standalone bundle", title: "Build your own bundle" },
  MIX_MATCH: { name: "Mix & match", title: "Build your own bundle!" },
  TIERED_MIX_MATCH: { name: "Tiered mix & match", title: "Pick more, save more!" },
};

const normalize = (name: unknown) => String(name ?? "").trim().toLowerCase();

/**
 * Response to return when a bundle can't be saved under this name (empty, or
 * used by another bundle of the shop), otherwise null. Pass null as `bundleId`
 * for a new bundle. A bundle that keeps its name is always accepted, so bundles
 * that already shared a name can still be edited.
 */
export async function rejectBundleName(shop: string, name: unknown, bundleId: string | null) {
  const wanted = normalize(name);
  let message = "";
  if (!wanted) {
    message = "Enter a bundle name.";
  } else if (String(name).trim().length > 100) {
    message = "Bundle name can be up to 100 characters.";
  } else {
    const bundles = await db.bundle.findMany({ where: { shop }, select: { id: true, name: true } });
    const unchanged = bundles.some((b) => b.id === bundleId && normalize(b.name) === wanted);
    if (!unchanged && bundles.some((b) => b.id !== bundleId && normalize(b.name) === wanted)) {
      message = "Another bundle already has this name. Enter a different name.";
    }
  }
  if (!message) return null;
  return json(
    { success: false, error: message, nameError: { name: String(name ?? "").trim(), message } },
    { status: 400 },
  );
}

/**
 * Starting values of a bundle that isn't in the database yet, in the shape the
 * editors read. The suggested name is one the shop doesn't use.
 */
export async function newBundleDraft(shop: string, bundleType: string) {
  // Opened by a link or an old address: the type page shows what the plan includes.
  if (!canCreateType((await getShopPlanFromDB(shop)).key, bundleType)) throw redirect("/app/bundles/new");

  const { name, title } = DEFAULTS[bundleType];
  const used = new Set(
    (await db.bundle.findMany({ where: { shop }, select: { name: true } })).map((b) => normalize(b.name)),
  );
  let freeName = name;
  for (let n = 2; used.has(normalize(freeName)); n++) freeName = `${name} ${n}`;

  const isTiered = bundleType === "TIERED_MIX_MATCH";
  const percentBreak = (quantity: number, discountValue: number, description: string) => ({
    id: `new-${quantity}`,
    type: "FIXED_QUANTITY",
    quantity,
    maxQuantity: null,
    discountType: "PERCENTAGE",
    discountValue,
    savingsText: discountValue ? "Save {{discount_value}}{{discount_unit}}" : "",
    description,
    freeShipping: false,
  });
  const buyTwo = percentBreak(2, 10, "Buy {{quantity}} and get a discount!");

  return {
    id: NEW_BUNDLE_ID,
    name: freeName,
    title,
    bundleType,
    status: "ACTIVE",
    showWidget: bundleType !== "STANDALONE_BUNDLE",
    unlistedOnShopify: false,
    prioritySequence: 1,
    productSelectionType: "ALL_PRODUCTS",
    selectedProductIds: null,
    applyOnSubscriptions: false,
    numberOfRenewals: "Unlimited",
    quantityBreaks:
      bundleType === "QUANTITY_BREAKS" ? [percentBreak(1, 0, "Buy 1"), buyTwo] : [buyTwo],
    discountCombination: null,
    widgetSettings: null,
    classicBundleSettings: null,
    classicBundleItems: [],
    standaloneBundleProduct: null,
    standaloneBundleItems: [],
    mixMatchSettings: { minItems: isTiered ? 1 : 3, discountValue: isTiered ? 0 : 10 },
    mixMatchItems: [],
    mixMatchTiers: isTiered
      ? [[2, 10], [3, 15], [5, 25]].map(([quantity, discountValue]) => ({
          id: `new-${quantity}`,
          quantity,
          discountType: "PERCENTAGE",
          discountValue,
          label: null,
        }))
      : [],
  };
}

/**
 * First save of a new bundle: creates the row, then runs the editor's own
 * action on it. If that rejects or fails, the row is removed again, so a bundle
 * only exists once it was saved. Adds `createdPath` for the editor to open.
 */
export async function createThenSave(
  args: ActionFunctionArgs,
  bundleTypes: string[],
  save: (args: ActionFunctionArgs) => Promise<Response>,
): Promise<Response> {
  const { session, admin } = await authenticate.admin(args.request);
  const shop = session.shop;
  const formData = await args.request.clone().formData();
  const intent = formData.get("intent");
  if (intent === "uploadImage") return save(args); // doesn't touch the bundle
  if (intent !== "save") return json({ success: false, error: "Save the bundle first." }, { status: 400 });

  const data = JSON.parse(formData.get("data") as string);
  const bundleType = bundleTypes.find((type) => type === data.bundleType) ?? bundleTypes[0];

  if (!canCreateType((await getShopPlanFromDB(shop)).key, bundleType)) {
    return json(
      {
        success: false,
        error: "This bundle type is available on the Pro plan. Upgrade your plan to create one.",
      },
      { status: 403 },
    );
  }

  const access = await canAddBundle(shop);
  if (!access.canAdd) {
    return json(
      {
        success: false,
        error: `You've reached the ${access.planLabel} plan limit of ${access.limit} active bundle${access.limit === 1 ? "" : "s"}. Pause a bundle or upgrade your plan to create more.`,
      },
      { status: 403 },
    );
  }
  const nameRejected = await rejectBundleName(shop, data.name, null);
  if (nameRejected) return nameRejected;

  const isBreaks = bundleType === "QUANTITY_BREAKS" || bundleType === "VOLUME_DISCOUNT";
  const { id } = await db.bundle.create({
    data: {
      shop,
      name: data.name.trim(),
      title: data.title || DEFAULTS[bundleType].title,
      bundleType,
      status: "PAUSED", // off until the save below has written everything
      prioritySequence: 1,
      showWidget: bundleType !== "STANDALONE_BUNDLE",
      ...(isBreaks && {
        widgetSettings: {
          create: {
            shop,
            colors: JSON.stringify({ primary: "#5C6AC4", secondary: "#47C1BF", accent: "#00848E" }),
          },
        },
      }),
      ...(bundleType === "STANDALONE_BUNDLE" && { standaloneBundleProduct: { create: { shop } } }),
    },
    select: { id: true },
  });
  const undo = async () => {
    await db.bundle.deleteMany({ where: { id, shop } });
    await db.bundleSubscriptionSettings.deleteMany({ where: { bundle_id: id } });
  };

  try {
    const response = await save({ ...args, params: { ...args.params, id } });
    const body = await response.clone().json();
    if (!body?.success) {
      await undo();
      return response;
    }
    await saveBundlePlan(admin, shop, id);
    return json({ ...body, createdPath: getBundleEditPath({ id, bundleType }) });
  } catch (err) {
    await undo();
    if (err instanceof Response) throw err;
    console.error("[newBundle] First save failed:", err);
    return json({ success: false, error: "Failed to save bundle. Please try again." }, { status: 500 });
  }
}
