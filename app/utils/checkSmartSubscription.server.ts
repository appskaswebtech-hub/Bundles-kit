// app/utils/checkSmartSubscription.server.ts

import db from "../db.server";

// A store's own settings sit in the same table as the bundles' settings, under
// this id. One store must never read another store's API key.
const shopRowId = (shop: string) => `shop:${shop}`;

export type SmartSubscriptionSettings = {
  smartIntegration: boolean;
  enableVolumeDiscounts: boolean;
  apiKey: string;
};

export async function getSmartSubscriptionSettings(shop: string): Promise<SmartSubscriptionSettings> {
  const row = await db.bundleSubscriptionSettings.findUnique({
    where: { bundle_id: shopRowId(shop) },
  });
  return {
    smartIntegration: row?.enable_smart_subscription ?? false,
    enableVolumeDiscounts: row?.subscription_enabled ?? false,
    apiKey: row?.smartsubapikey ?? "",
  };
}

export async function saveSmartSubscriptionSettings(shop: string, settings: SmartSubscriptionSettings) {
  const data = {
    enable_smart_subscription: settings.smartIntegration,
    subscription_enabled: settings.enableVolumeDiscounts,
    smartsubapikey: settings.apiKey || null,
  };
  await db.bundleSubscriptionSettings.upsert({
    where: { bundle_id: shopRowId(shop) },
    update: data,
    create: { bundle_id: shopRowId(shop), ...data },
  });
}

/** Used when the app is uninstalled. */
export async function deleteSmartSubscriptionSettings(shop: string) {
  await db.bundleSubscriptionSettings.deleteMany({ where: { bundle_id: shopRowId(shop) } });
}

export type KeyCheck = "ok" | "invalid" | "unreachable";

/** Asks Smart Subscriptions whether it accepts the key. */
export async function checkApiKey(apiKey: string): Promise<KeyCheck> {
  try {
    const response = await fetch("https://subscription.kaswebtechsolutions.com/api/selling-plans", {
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok) return "ok";
    return response.status === 401 || response.status === 403 ? "invalid" : "unreachable";
  } catch {
    // Includes a key with characters that can't be sent in a header.
    return /^[\x21-\x7e]+$/.test(apiKey) ? "unreachable" : "invalid";
  }
}

export async function checkSmartSubscriptionInstalled(
  shop: string,
  apiKey?: string
): Promise<boolean> {
  try {
    const key = apiKey || (await getSmartSubscriptionSettings(shop)).apiKey;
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
  shop: string,
  apiKey?: string
): Promise<SmartSubscriptionPlan[] | null> {
  try {
    const key = apiKey || (await getSmartSubscriptionSettings(shop)).apiKey;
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
