// Which products a bundle shortcode shows. Shared by the app and the server.

/** More than this would make the widget slow to load. */
export const MAX_SHORTCODE_PRODUCTS = 50;

/** Product IDs from their saved JSON text. */
export function savedProductIds(selectedProductIds: string | null | undefined): string[] {
  try {
    const ids = JSON.parse(selectedProductIds || "[]");
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch {
    return [];
  }
}
