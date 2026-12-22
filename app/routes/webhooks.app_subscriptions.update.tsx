import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// Statuses that mean the subscription is no longer billing the merchant —
// e.g. cancelled from the Shopify admin billing page, expired, declined, or
// frozen for non-payment. In all of these cases we drop the shop back to Free.
const DOWNGRADE_STATUSES = ["CANCELLED", "EXPIRED", "DECLINED", "FROZEN"];

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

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

    console.log(
      `[Webhook] app_subscriptions/update — downgraded ${shop} to Free (subscription ${status})`,
    );

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[Webhook] app_subscriptions/update failed:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};
