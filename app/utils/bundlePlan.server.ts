import { PLANS, getPlanByShopifyName } from "../config/plans";
import { getShopPlanFromDB } from "./planUtils";

export type PlanKey = keyof typeof PLANS;

// Which plan a bundle was created on is kept on Shopify, in metafields of this
// app's installation: one per bundle, with the bundle id as the key.
const NAMESPACE = "bundle_plan";

/** Remember the shop's current plan as the one this bundle was created on. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function saveBundlePlan(admin: any, shop: string, bundleId: string) {
  try {
    const plan = (await getShopPlanFromDB(shop)).key ?? "free";
    const idResponse = await admin.graphql(`#graphql
      query { currentAppInstallation { id } }`);
    const ownerId = (await idResponse.json()).data.currentAppInstallation.id;
    const response = await admin.graphql(
      `#graphql
      mutation SaveBundlePlan($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { field message } }
      }`,
      {
        variables: {
          metafields: [
            { ownerId, namespace: NAMESPACE, key: bundleId, type: "single_line_text_field", value: plan },
          ],
        },
      },
    );
    const errors = (await response.json()).data?.metafieldsSet?.userErrors;
    if (errors?.length) console.error("[bundlePlan] Save failed:", errors);
  } catch (err) {
    // Only a label: never fail the bundle save because of it.
    console.error("[bundlePlan] Save failed:", err);
  }
}

/**
 * Plan each bundle was created on, by bundle id. Bundles from before this was
 * saved are worked out from the shop's subscription history: the newest
 * subscription started before the bundle, or Free if there was none. Shopify
 * doesn't tell when a subscription ended, so a bundle made after going back to
 * Free gets the earlier paid plan. Returns {} (no badges) if the shop is on
 * Advanced now, or if Shopify can't be reached.
 */
export async function getBundlePlans(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  shop: string,
  bundles: { id: string; createdAt: Date }[],
): Promise<Record<string, PlanKey>> {
  if (bundles.length === 0) return {};
  try {
    if ((await getShopPlanFromDB(shop)).key === "advanced") return {};

    const response = await admin.graphql(`#graphql
      query BundlePlans {
        currentAppInstallation {
          ${bundles
            .map((b, i) => `b${i}: metafield(namespace: "${NAMESPACE}", key: "${b.id}") { value }`)
            .join("\n          ")}
          allSubscriptions(first: 100, sortKey: CREATED_AT, reverse: true) {
            nodes { name status createdAt }
          }
        }
      }`);
    const installation = (await response.json()).data.currentAppInstallation;
    // Leaves out subscriptions the merchant never approved.
    const started = installation.allSubscriptions.nodes.filter((s: { status: string }) =>
      ["ACTIVE", "CANCELLED", "FROZEN"].includes(s.status),
    );

    const plans: Record<string, PlanKey> = {};
    bundles.forEach((bundle, i) => {
      const saved = installation[`b${i}`]?.value;
      const subscription = started.find(
        (s: { createdAt: string }) => new Date(s.createdAt) <= bundle.createdAt,
      );
      const plan = saved ?? (subscription ? getPlanByShopifyName(subscription.name) : "free");
      if (plan && plan in PLANS) plans[bundle.id] = plan as PlanKey;
    });
    return plans;
  } catch (err) {
    console.error("[bundlePlan] Load failed:", err);
    return {};
  }
}
