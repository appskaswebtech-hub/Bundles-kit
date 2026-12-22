import crypto from "crypto";

// Verifies the `signature` param Shopify's App Proxy attaches to every
// forwarded storefront request. See: https://shopify.dev/docs/apps/build/online-store/display-dynamic-data
export function verifyProxySignature(query: URLSearchParams): boolean {
  const signature = query.get("signature");
  if (!signature) return false;

  const secret = process.env.SHOPIFY_API_SECRET || "";

  const params: string[] = [];
  query.forEach((value, key) => {
    if (key !== "signature") {
      params.push(`${key}=${value}`);
    }
  });
  params.sort();
  const message = params.join("");

  const computed = crypto.createHmac("sha256", secret).update(message).digest("hex");

  return computed === signature;
}
