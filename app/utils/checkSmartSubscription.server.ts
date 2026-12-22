// app/utils/checkSmartSubscription.server.ts

import db from "../db.server";

export const SMART_SUB_GLOBAL_BUNDLE_ID = "__shop_global__";

async function getStoredApiKey(): Promise<string | null> {
  const settings = await db.bundleSubscriptionSettings.findUnique({
    where: { bundle_id: SMART_SUB_GLOBAL_BUNDLE_ID },
  });
  return settings?.smartsubapikey || null;
}

export async function checkSmartSubscriptionInstalled(
  apiKey?: string
): Promise<boolean> {
  try {
    const key = apiKey || (await getStoredApiKey());
    if (!key) return false;

    const response = await fetch(
      "https://subscription.kaswebtechsolutions.com/api/selling-plans",
      {
        method: "GET",
        headers: {
          "x-api-key": key,
        },
      }
    );

    return response.ok;
  } catch (err) {
    console.error("[SmartSubscription] Check failed:", err);
    return false;
  }
}

export type SmartSubscriptionVariant = {
  id: string;
  title: string;
  price: string;
  sku: string | null;
};

export type SmartSubscriptionProduct = {
  id: string;
  title: string;
  handle: string;
  variants: SmartSubscriptionVariant[];
};

export type SmartSubscriptionPlan = {
  id: string;
  name: string;
  interval: string;
  intervalCount: number;
  discount: number;
  discountType: string;
  shopifyGroupId: string;
  products: SmartSubscriptionProduct[];
};

export async function getSmartSubscriptionPlans(
  apiKey?: string
): Promise<SmartSubscriptionPlan[] | null> {
  try {
    const key = apiKey || (await getStoredApiKey());
    if (!key) return null;

    const response = await fetch(
      "https://subscription.kaswebtechsolutions.com/api/selling-plans",
      {
        method: "GET",
        headers: {
          "x-api-key": key,
        },
      }
    );

    if (!response.ok) return null;

    const data = await response.json();
    return data.plans || [];
  } catch (err) {
    console.error("[SmartSubscription] Fetch plans failed:", err);
    return null;
  }
}
