import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getPlanByShopifyName } from "../config/plans";
import { updateShopPlan } from "../utils/planUtils";
import { pauseBundlesOverLimit } from "../utils/planLimit.server";

// Statuses that mean the subscription is no longer billing the merchant —
// e.g. cancelled from the Shopify admin billing page, expired, declined, or
// frozen for non-payment. In all of these cases we drop the shop back to Free.
const DOWNGRADE_STATUSES = ["CANCELLED", "EXPIRED", "DECLINED", "FROZEN"];

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, admin } = await authenticate.webhook(request);

  try {
    const subscription = (payload as any)?.app_subscription;
    const subscriptionId = subscription?.admin_graphql_api_id as
      | string
      | undefined;
    const status = subscription?.status as string | undefined;

    console.log(
      `[Webhook] app_subscriptions/update — shop=${shop} status=${status} id=${subscriptionId}`,
    );

    if (!status || !DOWNGRADE_STATUSES.includes(status)) {
      return new Response("OK", { status: 200 });
    }

    const shopPlan = await db.shopPlan.findUnique({ where: { shop } });

    // Only downgrade if this webhook refers to the subscription we currently
    // have on record — avoids clobbering a newer plan the merchant may have
    // already switched to right after this one was cancelled.
    if (shopPlan?.subscriptionId && shopPlan.subscriptionId !== subscriptionId) {
      return new Response("OK", { status: 200 });
    }

    // Switching between paid plans also cancels the old subscription. If the
    // shop has a new active one, record that plan instead of dropping to Free.
    if (admin) {
      const response = await admin.graphql(
        `#graphql
        query { currentAppInstallation { activeSubscriptions { id name status } } }`,
      );
      const result: any = await response.json();
      const installation = result?.data?.currentAppInstallation;
      // Unknown state: fail so Shopify retries, rather than pausing by mistake.
      if (!installation) throw new Error("Could not read active subscriptions");
      const current = installation.activeSubscriptions.find(
        (s: any) => s.status === "ACTIVE" && s.id !== subscriptionId,
      );
      const currentKey = current && getPlanByShopifyName(current.name);
      if (currentKey) {
        await updateShopPlan(shop, currentKey, current.id);
        await pauseBundlesOverLimit(admin, shop, currentKey);
        return new Response("OK", { status: 200 });
      }
    }

    await db.shopPlan.upsert({
      where: { shop },
      update: {
        plan: "free",
        subscriptionId: null,
        status: "active",
        trialEndsAt: null,
      },
      create: {
        shop,
        plan: "free",
        subscriptionId: null,
        status: "active",
      },
    });

    // No admin = app uninstalled; its bundles are removed by that webhook.
    if (admin) await pauseBundlesOverLimit(admin, shop, "free");

    console.log(
      `[Webhook] app_subscriptions/update — downgraded ${shop} to Free (subscription ${status})`,
    );

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[Webhook] app_subscriptions/update failed:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};
