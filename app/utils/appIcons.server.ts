// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readIcon(admin: any, query: string, pick: (data: any) => any): Promise<string | null> {
  try {
    const response = await admin.graphql(query);
    return pick((await response.json())?.data)?.icon?.url ?? null;
  } catch (err) {
    // An icon is never worth failing the page for.
    console.error("[appIcons] Could not read the icon:", err);
    return null;
  }
}

/**
 * The icons this app and Smart Subscriptions have on Shopify right now.
 * Don't read `installation` here: Shopify returns null for other apps even when they are installed.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getAppIcons(admin: any) {
  const [own, smartSubscriptions] = await Promise.all([
    readIcon(
      admin,
      `#graphql
      query OwnIcon { currentAppInstallation { app { icon { url } } } }`,
      (data) => data?.currentAppInstallation?.app,
    ),
    readIcon(
      admin,
      `#graphql
      query SmartSubscriptionsIcon { appByHandle(handle: "kas-subscription") { icon { url } } }`,
      (data) => data?.appByHandle,
    ),
  ]);
  return { own, smartSubscriptions };
}
