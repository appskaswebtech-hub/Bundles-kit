import db from "../db.server";
import { PLANS } from "../config/plans";
import { getShopPlanFromDB } from "./planUtils";
import { syncBundleConfigToDiscount } from "./syncDiscount.server";
import { syncStandaloneBundleStatus } from "./syncStandaloneBundleProduct.server";

type PlanKey = keyof typeof PLANS;

/**
 * Call after a shop's plan changed. Keeps the oldest active bundles the plan
 * allows and sets the rest to PAUSED, so their widgets and discounts stop.
 * Nothing is deleted. Paused bundles are not re-activated on upgrade: the
 * merchant picks which ones to turn back on. Returns how many were paused.
 */
export async function pauseBundlesOverLimit(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  shop: string,
  planKey: string,
): Promise<number> {
  const limit = PLANS[planKey as PlanKey]?.bundleLimit;
  if (limit === undefined || !Number.isFinite(limit)) return 0;

  const active = await db.bundle.findMany({
    where: { shop, status: "ACTIVE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  const ids = active.slice(limit).map((b) => b.id);
  if (ids.length === 0) return 0;

  await db.bundle.updateMany({ where: { shop, id: { in: ids } }, data: { status: "PAUSED" } });
  console.log(`[planLimit] ${shop} on ${planKey}: set ${ids.length} bundle(s) to PAUSED`);

  try {
    await syncBundleConfigToDiscount(admin, shop);
  } catch (err) {
    console.error("[planLimit] Discount sync failed:", err);
  }
  // Standalone bundles are real Shopify products: take those offline too.
  await syncStandaloneBundleStatus(admin, shop, ids);

  return ids.length;
}

/**
 * Error message if activating these bundles would exceed the shop's plan,
 * otherwise null. Bundles that are already active never count as new.
 */
export async function activationLimitError(shop: string, bundleIds: string[]): Promise<string | null> {
  const activating = await db.bundle.count({
    where: { shop, id: { in: bundleIds }, status: { not: "ACTIVE" } },
  });
  if (activating === 0) return null;

  // No plan chosen yet counts as Free, same as canAddBundle().
  const dbPlan = await getShopPlanFromDB(shop);
  const plan = dbPlan.key ? PLANS[dbPlan.key as PlanKey] : PLANS.free;
  const active = await db.bundle.count({ where: { shop, status: "ACTIVE" } });
  if (active + activating <= plan.bundleLimit) return null;

  return `Your ${plan.label} plan allows ${plan.bundleLimit} active bundle${plan.bundleLimit === 1 ? "" : "s"}. Pause another bundle or upgrade your plan first.`;
}
